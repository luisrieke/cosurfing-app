import { usePathname, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { BlockButton } from '@/components/BlockButton';
import { ReportButton } from '@/components/ReportButton';
import { ProfileLink, UserAvatar } from '@/components/UserBadge';
import { Badge, Button, Icon, Input, Notice, Skeleton, Text } from '@/components/ui';
import { useBlocksVersion } from '@/hooks/useBlocksVersion';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { COMMENT_MAX_LENGTH } from '@/lib/commentFilter';
import { formatTimeAgo } from '@/lib/format';
import { signUpHref } from '@/lib/funnel';
import { addPostComment, deletePostComment, getPostComments, type PostComment } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

// The filter usually answers within a few seconds; after that the comment waits for a person.
const RECHECK_MS = [2500, 6000, 12000];
const AVATAR_SIZE = 32;

function confirm(message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: strings.common.delete, style: 'destructive', onPress: onYes },
  ]);
}

/** Comments under one feed post: signed-in members read and write them; new ones are checked first. */
export function PostComments({
  postKey,
  focusKey = 0,
  onCount,
}: {
  postKey: string;
  /** Focuses the comment box whenever it changes to a value above 0. */
  focusKey?: number;
  onCount?: (count: number) => void;
}) {
  const { user, ready } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const blocks = useBlocksVersion();
  const comments = useQuery(`post-comments:${postKey}:${user?.id ?? ''}:${blocks}`, () => getPostComments(postKey), Boolean(user) && ready);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitingId, setWaitingId] = useState<string | null>(null);
  const [checks, setChecks] = useState(0);
  const { refetch } = comments;

  const rows = comments.data ?? [];
  const waiting = waitingId ? rows.find((c) => c.id === waitingId) : undefined;
  const stillPending = waiting?.status === 'pending';

  useEffect(() => {
    if (!waitingId || !stillPending || checks >= RECHECK_MS.length) return;
    const t = setTimeout(() => {
      setChecks((n) => n + 1);
      void refetch();
    }, RECHECK_MS[checks]);
    return () => clearTimeout(t);
  }, [waitingId, stillPending, checks, refetch]);

  const visibleCount = rows.filter((c) => c.status === 'visible').length;
  useEffect(() => {
    if (comments.data) onCount?.(visibleCount);
  }, [comments.data, visibleCount, onCount]);

  if (!user) {
    return (
      <View style={styles.locked}>
        <Icon name="message-circle" size={16} color={colors.textMuted} />
        <Text variant="small" tone="muted" style={styles.flex}>
          {strings.comments.signIn}
        </Text>
        <Button title={strings.comments.signUp} size="sm" onPress={() => router.push(signUpHref(pathname))} />
      </View>
    );
  }

  const tooLong = draft.trim().length > COMMENT_MAX_LENGTH;
  const send = async () => {
    const body = draft.trim();
    if (!body || tooLong) return;
    setSending(true);
    setError(null);
    try {
      const id = await addPostComment(postKey, body);
      setDraft('');
      setWaitingId(id);
      setChecks(0);
      await refetch();
    } catch (e) {
      setError(e instanceof Error && e.message.includes('rate_limited') ? strings.comments.rateLimited : strings.comments.failed);
    } finally {
      setSending(false);
    }
  };

  const remove = (c: PostComment) =>
    confirm(strings.comments.deleteConfirm, () => {
      void deletePostComment(c.id)
        .then(() => refetch())
        .catch(() => setError(strings.common.somethingWentWrong));
    });

  return (
    <View style={styles.root}>
      <Text variant="heading">{strings.comments.title}</Text>
      {comments.loading && !comments.data ? (
        <Skeleton height={60} />
      ) : rows.length === 0 ? (
        <Text tone="muted">{strings.comments.empty}</Text>
      ) : (
        rows.map((c) => <CommentRow key={c.id} comment={c} ownId={user.id} onDelete={() => remove(c)} />)
      )}

      {stillPending ? (
        <Notice tone="info" body={checks >= RECHECK_MS.length ? strings.comments.heldHint : strings.comments.pendingHint} />
      ) : null}
      {error ? <Notice tone="danger" body={error} /> : null}

      <View style={styles.composer}>
        <Input
          key={focusKey}
          autoFocus={focusKey > 0}
          value={draft}
          onChangeText={setDraft}
          placeholder={strings.comments.placeholder}
          multiline
          maxLength={COMMENT_MAX_LENGTH + 50}
          error={tooLong ? strings.comments.tooLong(COMMENT_MAX_LENGTH) : null}
          accessibilityLabel={strings.comments.placeholder}
        />
        <View style={styles.composerFoot}>
          <Text variant="caption" tone="faint" style={styles.flex}>
            {strings.comments.rules}
          </Text>
          <Button title={strings.comments.send} size="sm" loading={sending} disabled={!draft.trim() || tooLong} onPress={() => void send()} />
        </View>
      </View>
    </View>
  );
}

function CommentRow({ comment: c, ownId, onDelete }: { comment: PostComment; ownId: string; onDelete: () => void }) {
  return (
    <View style={styles.row}>
      <ProfileLink userId={c.user_id} style={styles.avatarLink}>
        <UserAvatar name={c.display_name} path={c.avatar_path} size={AVATAR_SIZE} />
      </ProfileLink>
      <View style={styles.flex}>
        <Text>
          <Text variant="bodyStrong">{`${c.display_name} `}</Text>
          {c.body}
        </Text>
        <View style={styles.meta}>
          <Text variant="caption" tone="faint">
            {formatTimeAgo(c.created_at)}
          </Text>
          {c.status === 'pending' ? <Badge label={strings.comments.inReview} tone="warning" icon="clock" /> : null}
          {c.can_delete ? (
            <Pressable onPress={onDelete} accessibilityRole="button" hitSlop={8}>
              <Text variant="caption" tone="faint">
                {strings.comments.delete}
              </Text>
            </Pressable>
          ) : null}
          {c.user_id !== ownId && c.status === 'visible' ? <ReportButton type="comment" id={c.id} /> : null}
          {c.user_id !== ownId ? <BlockButton userId={c.user_id} name={c.display_name} /> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  // On web `flex: 0` means a 0% basis, so without a min width the link collapses under the avatar.
  avatarLink: {
    flex: 0,
    flexShrink: 0,
    width: AVATAR_SIZE,
    minWidth: AVATAR_SIZE,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: spacing.md,
    rowGap: spacing.xs,
    marginTop: spacing.xs,
  },
  composer: {
    gap: spacing.sm,
  },
  composerFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  locked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
});
