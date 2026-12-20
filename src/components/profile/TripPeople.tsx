import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';

import { UserAvatar } from '@/components/UserBadge';
import { Button, Icon, Input, Notice, Text } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { useQuery } from '@/hooks/useQuery';
import { looksLikeEmail, tripJoinPath, whatsAppShareUrl } from '@/lib/invites';
import { getTripInviteLink, inviteToTrip, inviteToTripByEmail, searchTripInvitees } from '@/lib/queries';
import { shareLink, siteLink } from '@/lib/share';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { TripEmailInvite, TripMember } from '@/lib/types';

function inviteError(err: unknown): string {
  const message = err instanceof Error ? err.message : '';
  if (message.includes('rate_limited')) return strings.trip.inviteRateLimited;
  if (message.includes('too_many_trip_members')) return strings.trip.inviteTooMany;
  if (message.includes('invalid_email')) return strings.trip.inviteInvalidEmail;
  if (message.includes('own_email')) return strings.trip.inviteOwnEmail;
  return strings.trip.inviteFailed;
}

function confirmAction(message: string, yes: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: yes, onPress: onYes },
  ]);
}

/**
 * The people on a trip. The owner can remove anyone; `onRemove` is left out for everyone else.
 * Pending email invites come last; whoever sees them (the owner or their sender) can take them back.
 */
export function TripPeople({
  members,
  emailInvites = [],
  viewerId,
  onRemove,
  onCancelEmail,
  busyId,
}: {
  members: TripMember[];
  emailInvites?: TripEmailInvite[];
  viewerId: string | null;
  onRemove?: (member: TripMember) => void;
  onCancelEmail?: (invite: TripEmailInvite) => void;
  busyId: string | null;
}) {
  const router = useRouter();
  const s = strings.trip;
  return (
    <View style={styles.people}>
      {members.map((m) => {
        const label = m.status === 'owner' ? s.owner : m.status === 'invited' ? s.invited : null;
        return (
          <View key={m.id} style={styles.person}>
            <Pressable
              onPress={() => router.push(`/u/${m.id}?tab=travels`)}
              accessibilityRole="link"
              accessibilityLabel={m.name}
              style={({ pressed }) => [styles.personLink, pressed && styles.pressed]}
            >
              <View style={m.status === 'invited' ? styles.faded : undefined}>
                <UserAvatar name={m.name} path={m.avatar_path} size={36} />
              </View>
              <View style={styles.flex}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {m.id === viewerId ? `${m.name} (${s.you})` : m.name}
                </Text>
                {label ? (
                  <Text variant="small" tone="muted">
                    {label}
                  </Text>
                ) : null}
              </View>
            </Pressable>
            {onRemove && m.status !== 'owner' && m.id !== viewerId ? (
              busyId === m.id ? (
                <ActivityIndicator size="small" color={colors.textMuted} />
              ) : (
                <Pressable
                  onPress={() => onRemove(m)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={m.status === 'invited' ? s.cancelInvite(m.name) : s.removeMember(m.name)}
                  style={styles.iconBtn}
                >
                  <Icon name="x" size={16} color={colors.textMuted} />
                </Pressable>
              )
            ) : null}
          </View>
        );
      })}
      {emailInvites.map((inv) => (
        <View key={inv.id} style={styles.person}>
          <View style={styles.personLink}>
            <View style={[styles.mailAvatar, styles.faded]}>
              <Icon name="mail" size={16} color={colors.textMuted} />
            </View>
            <View style={styles.flex}>
              <Text variant="bodyStrong" numberOfLines={1}>
                {inv.email}
              </Text>
              <Text variant="small" tone="muted">
                {s.invitedByEmail}
              </Text>
            </View>
          </View>
          {onCancelEmail ? (
            busyId === inv.id ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : (
              <Pressable
                onPress={() => onCancelEmail(inv)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={s.cancelEmailInvite(inv.email)}
                style={styles.iconBtn}
              >
                <Icon name="x" size={16} color={colors.textMuted} />
              </Pressable>
            )
          ) : null}
        </View>
      ))}
    </View>
  );
}

/**
 * Invite people onto the trip: search members by name (or pick from your connections), type an
 * email address to send a personal join link, or share the trip's invite link.
 */
export function TripInvitePanel({
  tripId,
  place,
  isOwner,
  onInvited,
  onClose,
}: {
  tripId: string;
  /** "Horsens, Denmark", for the share text. */
  place: string;
  isOwner: boolean;
  onInvited: () => void;
  onClose: () => void;
}) {
  const s = strings.trip;
  const [query, setQuery] = useState('');
  const term = useDebounced(query.trim(), 300);
  const email = looksLikeEmail(query) ? query.trim().toLowerCase() : null;
  const searching = term.length >= 2 && !email;
  const results = useQuery(
    `trip-invitees:${tripId}:${searching ? term : ''}`,
    () => searchTripInvitees(tripId, searching ? term : ''),
    !email,
  );
  const [sent, setSent] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const invite = async (userId: string) => {
    setBusy(userId);
    setError(null);
    try {
      await inviteToTrip(tripId, userId);
      setSent((prev) => new Set(prev).add(userId));
      onInvited();
    } catch (err) {
      setError(inviteError(err));
    } finally {
      setBusy(null);
    }
  };

  const inviteEmail = async (address: string) => {
    setBusy(address);
    setError(null);
    try {
      await inviteToTripByEmail(tripId, address);
      setSent((prev) => new Set(prev).add(address));
      onInvited();
    } catch (err) {
      setError(inviteError(err));
    } finally {
      setBusy(null);
    }
  };

  const rows = email ? [] : (results.data ?? []);
  const stale = query.trim() !== term;
  const emailSent = email !== null && sent.has(email);
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <Text variant="bodyStrong" style={styles.flex}>
          {s.invitePeople}
        </Text>
        <Button title={s.close} variant="ghost" size="sm" onPress={onClose} />
      </View>
      <Text variant="small" tone="muted">
        {s.inviteHint}
      </Text>
      <Input
        value={query}
        onChangeText={setQuery}
        placeholder={s.invitePlaceholder}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        inputMode={query.includes('@') ? 'email' : 'text'}
        returnKeyType={email ? 'send' : 'search'}
        onSubmitEditing={() => {
          if (email && !emailSent && busy === null) void inviteEmail(email);
        }}
        autoFocus
      />
      {email ? (
        <View style={styles.result}>
          <View style={styles.mailAvatar}>
            <Icon name="mail" size={16} color={colors.textMuted} />
          </View>
          <View style={styles.flex}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {s.inviteByEmail(email)}
            </Text>
            <Text variant="small" tone="muted">
              {s.inviteByEmailHint}
            </Text>
          </View>
          <Button
            title={emailSent ? s.inviteSent : s.sendEmailInvite}
            icon={emailSent ? 'check' : 'send'}
            variant={emailSent ? 'ghost' : 'secondary'}
            size="sm"
            loading={busy === email}
            disabled={emailSent || (busy !== null && busy !== email)}
            onPress={() => void inviteEmail(email)}
          />
        </View>
      ) : null}
      {!email && !searching && rows.length > 0 ? (
        <Text variant="small" tone="muted">
          {s.inviteSuggestions}
        </Text>
      ) : null}
      {!email && results.loading && !results.data ? <ActivityIndicator size="small" color={colors.textMuted} style={styles.start} /> : null}
      {rows.length > 0 ? (
        <View style={styles.results}>
          {rows.map((r) => {
            const done = sent.has(r.id);
            return (
              <View key={r.id} style={styles.result}>
                <UserAvatar name={r.display_name} path={r.avatar_path} size={32} />
                <Text variant="bodyStrong" numberOfLines={1} style={styles.flex}>
                  {r.display_name}
                </Text>
                <Button
                  title={done ? s.inviteSent : s.invite}
                  icon={done ? 'check' : 'user-plus'}
                  variant={done ? 'ghost' : 'secondary'}
                  size="sm"
                  loading={busy === r.id}
                  disabled={done || (busy !== null && busy !== r.id)}
                  onPress={() => void invite(r.id)}
                />
              </View>
            );
          })}
        </View>
      ) : !email && results.data && !stale ? (
        <Text variant="small" tone="muted">
          {searching ? s.inviteNone : s.inviteNoConnections}
        </Text>
      ) : null}
      {error ? <Notice tone="warning" body={error} /> : null}
      <TripInviteLink tripId={tripId} place={place} isOwner={isOwner} />
    </View>
  );
}

/** The trip's shareable join link, with share, WhatsApp and (for the owner) a button to replace it. */
function TripInviteLink({ tripId, place, isOwner }: { tripId: string; place: string; isOwner: boolean }) {
  const s = strings.trip;
  const link = useQuery(`trip-invite-link:${tripId}`, () => getTripInviteLink(tripId), true);
  const [note, setNote] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const url = link.data ? siteLink(tripJoinPath(link.data)) : null;

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 3000);
    return () => clearTimeout(t);
  }, [note]);

  const share = async () => {
    if (!url) return;
    const result = await shareLink(url, s.shareTitle(place), s.shareText(place));
    if (result === 'copied') setNote(s.linkCopied);
    else if (result === 'failed') setNote(s.shareFailed);
  };
  const whatsApp = () => {
    if (url) void Linking.openURL(whatsAppShareUrl(s.shareText(place), url)).catch(() => setNote(s.shareFailed));
  };
  const reset = () =>
    confirmAction(s.confirmResetLink, s.resetLink, () => {
      setResetting(true);
      void getTripInviteLink(tripId, true)
        .then((token) => {
          link.setData(() => token);
          setNote(s.linkReset);
        })
        .catch(() => setNote(s.linkFailed))
        .finally(() => setResetting(false));
    });

  return (
    <View style={styles.linkBox}>
      <View style={styles.panelHeader}>
        <Icon name="link" size={16} color={colors.text} />
        <Text variant="bodyStrong" style={styles.flex}>
          {s.inviteLink}
        </Text>
      </View>
      <Text variant="small" tone="muted">
        {s.inviteLinkHint}
      </Text>
      {link.error && !link.data ? (
        <Notice tone="warning" body={s.linkFailed} />
      ) : !url ? (
        <ActivityIndicator size="small" color={colors.textMuted} style={styles.start} />
      ) : (
        <>
          <Text variant="small" numberOfLines={1} selectable style={styles.url}>
            {url}
          </Text>
          <View style={styles.linkButtons}>
            <Button title={s.shareLink} icon="share-2" variant="secondary" size="sm" onPress={() => void share()} />
            <Button title={s.whatsApp} icon="message-circle" variant="ghost" size="sm" onPress={whatsApp} />
            {isOwner ? <Button title={s.resetLink} icon="refresh-cw" variant="ghost" size="sm" loading={resetting} onPress={reset} /> : null}
          </View>
        </>
      )}
      {note ? (
        <Text variant="caption" tone="muted">
          {note}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  people: {
    gap: 2,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  personLink: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.xs,
    borderRadius: radius.md,
  },
  pressed: {
    backgroundColor: colors.bgMuted,
  },
  faded: {
    opacity: 0.5,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  iconBtn: {
    padding: spacing.xs,
  },
  panel: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  start: {
    alignSelf: 'flex-start',
  },
  results: {
    gap: spacing.xs,
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 2,
  },
  mailAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgMuted,
  },
  linkBox: {
    gap: spacing.sm,
    marginTop: spacing.xs,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  url: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  linkButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
