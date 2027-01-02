import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button, Icon, Input, Notice, Text } from '@/components/ui';
import { UserAvatar } from '@/components/UserBadge';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { useDebounced } from '@/hooks/useDebounced';
import { useQuery } from '@/hooks/useQuery';
import { REVIEW_INVITE_BATCH, reviewInviteOutcome } from '@/lib/invites';
import { inviteToReview, searchReviewInvitees } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { ReviewInvitee } from '@/lib/types';

type Status = ReviewInvitee['status'];

/**
 * Both ways to ask others for a review of a place the member reviewed: pick members on Cosurfing
 * (their connections first, anyone by name), who then get an email with a link to the review
 * form, or share the personal invite link as before.
 */
export function InviteToReviewSheet({
  visible,
  placeId,
  placeName,
  onShare,
  onWhatsApp,
  note,
  onClose,
}: {
  visible: boolean;
  placeId: string;
  placeName: string;
  onShare: () => void;
  onWhatsApp: () => void;
  /** Feedback of the link buttons ("Link copied …"). */
  note: string | null;
  onClose: () => void;
}) {
  const r = strings.review;
  const { isDesktop } = useBreakpoint();
  const [query, setQuery] = useState('');
  const term = useDebounced(query.trim(), 300);
  const searching = term.length >= 2;
  const results = useQuery(
    `review-invitees:${placeId}:${searching ? term : ''}`,
    () => searchReviewInvitees(placeId, searching ? term : ''),
    visible,
  );
  const [selected, setSelected] = useState<Map<string, ReviewInvitee>>(() => new Map());
  // Everyone ticked since the sheet opened, so people found by name stay listed after the search.
  const [picked, setPicked] = useState<Map<string, ReviewInvitee>>(() => new Map());
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'warning'; body: string } | null>(null);

  const notReviewed = results.error?.message.includes('not_reviewed') ?? false;
  const found = results.data ?? [];
  const rows = searching ? found : [...found, ...[...picked.values()].filter((p) => !found.some((f) => f.id === p.id))];
  const stale = query.trim() !== term;
  const statusOf = (p: ReviewInvitee): Status => statuses[p.id] ?? p.status;

  const close = () => {
    setQuery('');
    setSelected(new Map());
    setPicked(new Map());
    setResult(null);
    onClose();
  };

  const toggle = (p: ReviewInvitee) => {
    if (!selected.has(p.id) && selected.size >= REVIEW_INVITE_BATCH) {
      setResult({ tone: 'warning', body: r.inviteSelectionMax(REVIEW_INVITE_BATCH) });
      return;
    }
    setResult(null);
    setPicked((prev) => new Map(prev).set(p.id, p));
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(p.id)) next.delete(p.id);
      else next.set(p.id, p);
      return next;
    });
  };

  const send = async () => {
    if (selected.size === 0) return;
    setSending(true);
    setResult(null);
    try {
      const out = reviewInviteOutcome(await inviteToReview(placeId, [...selected.keys()]));
      setStatuses((prev) => {
        const next = { ...prev };
        for (const id of out.invited) next[id] = 'invited';
        for (const id of out.alreadyReviewed) next[id] = 'reviewed';
        return next;
      });
      const done = new Set([...out.invited, ...out.alreadyReviewed]);
      setSelected((prev) => new Map([...prev].filter(([id]) => !done.has(id))));
      const limit =
        out.limit === 'place_limit'
          ? r.invitePlaceLimit
          : out.limit === 'rate_limited'
            ? r.inviteRateLimited
            : out.limit === 'recipient_limit'
              ? r.inviteRecipientLimit
              : null;
      if (out.sent > 0) setResult({ tone: 'success', body: limit ? `${r.inviteSent(out.sent)} ${limit}` : r.inviteSent(out.sent) });
      else setResult({ tone: 'warning', body: limit ?? r.inviteNothingSent });
    } catch (e) {
      setResult({ tone: 'warning', body: (e as Error).message.includes('not_reviewed') ? r.inviteNotReviewed : r.inviteSendFailed });
    } finally {
      setSending(false);
    }
  };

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
                <Text variant="heading">{r.inviteSheetTitle}</Text>
                <Text variant="small" tone="muted" numberOfLines={1}>
                  {placeName}
                </Text>
              </View>
              <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={strings.common.close} hitSlop={8}>
                <Icon name="x" size={22} color={colors.textMuted} />
              </Pressable>
            </View>

            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
              <View style={styles.sectionHead}>
                <Icon name="users" size={16} color={colors.text} />
                <Text variant="bodyStrong" style={styles.flexShrink}>
                  {r.inviteFriendsTitle}
                </Text>
              </View>
              <Text variant="small" tone="muted">
                {r.inviteFriendsHint}
              </Text>

              {notReviewed ? (
                <Notice body={r.inviteNotReviewed} />
              ) : (
                <>
                  <Input
                    value={query}
                    onChangeText={setQuery}
                    placeholder={r.inviteSearchPlaceholder}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    returnKeyType="search"
                    accessibilityLabel={r.inviteSearchPlaceholder}
                  />
                  {!searching && rows.length > 0 ? (
                    <Text variant="smallStrong" tone="muted">
                      {r.inviteConnections}
                    </Text>
                  ) : null}
                  {results.loading && !results.data ? (
                    <ActivityIndicator color={colors.accent} style={styles.loading} />
                  ) : results.error ? (
                    <Notice tone="warning" body={r.inviteSearchLoadFailed} />
                  ) : rows.length > 0 ? (
                    <View style={styles.rows}>
                      {rows.map((p) => (
                        <PersonRow key={p.id} person={p} status={statusOf(p)} checked={selected.has(p.id)} onPress={() => toggle(p)} />
                      ))}
                    </View>
                  ) : results.data && !stale ? (
                    <Text variant="small" tone="muted">
                      {searching ? r.inviteNoResults : r.inviteNoConnections}
                    </Text>
                  ) : null}
                </>
              )}

              {result ? <Notice tone={result.tone} body={result.body} /> : null}

              {!notReviewed ? (
                <Button
                  title={r.inviteSend(selected.size)}
                  icon="send"
                  loading={sending}
                  disabled={selected.size === 0}
                  onPress={() => void send()}
                  fullWidth
                />
              ) : null}

              <View style={styles.linkBox}>
                <View style={styles.sectionHead}>
                  <Icon name="link" size={16} color={colors.text} />
                  <Text variant="bodyStrong" style={styles.flexShrink}>
                    {r.inviteLinkTitle}
                  </Text>
                </View>
                {/* The link buttons' feedback takes the hint's place, so it shows without scrolling. */}
                <Text variant={note ? 'smallStrong' : 'small'} tone={note ? 'accent' : 'muted'} accessibilityLiveRegion="polite">
                  {note ?? r.inviteLinkHint}
                </Text>
                <View style={styles.linkButtons}>
                  <Button title={r.inviteShare} icon="share-2" variant="secondary" size="sm" onPress={onShare} />
                  <Button title={r.inviteWhatsApp} icon="message-circle" variant="ghost" size="sm" onPress={onWhatsApp} />
                </View>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function PersonRow({ person, status, checked, onPress }: { person: ReviewInvitee; status: Status; checked: boolean; onPress: () => void }) {
  const r = strings.review;
  const label = status === 'reviewed' ? r.inviteStatusReviewed : status === 'invited' ? r.inviteStatusInvited : null;
  return (
    <Pressable
      style={[styles.row, checked ? styles.rowChecked : null, label ? styles.rowDone : null]}
      onPress={onPress}
      disabled={label !== null}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled: label !== null }}
      accessibilityLabel={label ? `${person.display_name}, ${label}` : person.display_name}
    >
      <UserAvatar name={person.display_name} path={person.avatar_path} size={36} />
      <Text variant="bodyStrong" numberOfLines={1} style={styles.flexShrink}>
        {person.display_name}
      </Text>
      {label ? (
        <View style={styles.status}>
          <Icon name="check" size={14} color={colors.textMuted} />
          <Text variant="caption" tone="muted">
            {label}
          </Text>
        </View>
      ) : (
        <Icon name={checked ? 'check-square' : 'square'} size={22} color={checked ? colors.accent : colors.textFaint} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flex: 1, minWidth: 0 },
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
    flexShrink: 1,
  },
  scrollContent: {
    gap: spacing.sm,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  loading: {
    paddingVertical: spacing.md,
  },
  rows: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowChecked: {
    backgroundColor: colors.cafeSoft,
    borderColor: colors.cafeSoft,
  },
  rowDone: {
    opacity: 0.7,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  linkBox: {
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  linkButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
