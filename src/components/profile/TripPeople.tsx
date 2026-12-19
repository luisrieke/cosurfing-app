import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { UserAvatar } from '@/components/UserBadge';
import { Button, Icon, Input, Notice, Text } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { useQuery } from '@/hooks/useQuery';
import { inviteToTrip, searchTripInvitees } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { TripMember } from '@/lib/types';

function inviteError(err: unknown): string {
  const message = err instanceof Error ? err.message : '';
  if (message.includes('rate_limited')) return strings.trip.inviteRateLimited;
  if (message.includes('too_many_trip_members')) return strings.trip.inviteTooMany;
  return strings.trip.inviteFailed;
}

/** The people on a trip. The owner can remove anyone; `onRemove` is left out for everyone else. */
export function TripPeople({
  members,
  viewerId,
  onRemove,
  busyId,
}: {
  members: TripMember[];
  viewerId: string | null;
  onRemove?: (member: TripMember) => void;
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
    </View>
  );
}

/** Search people by name (or pick from your connections) and invite them onto the trip. */
export function TripInvitePanel({ tripId, onInvited, onClose }: { tripId: string; onInvited: () => void; onClose: () => void }) {
  const s = strings.trip;
  const [query, setQuery] = useState('');
  const term = useDebounced(query.trim(), 300);
  const searching = term.length >= 2;
  const results = useQuery(`trip-invitees:${tripId}:${searching ? term : ''}`, () => searchTripInvitees(tripId, searching ? term : ''), true);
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

  const rows = results.data ?? [];
  const stale = query.trim() !== term;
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
      <Input value={query} onChangeText={setQuery} placeholder={s.invitePlaceholder} autoCapitalize="words" autoCorrect={false} autoFocus />
      {!searching && rows.length > 0 ? (
        <Text variant="small" tone="muted">
          {s.inviteSuggestions}
        </Text>
      ) : null}
      {results.loading && !results.data ? <ActivityIndicator size="small" color={colors.textMuted} style={styles.start} /> : null}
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
      ) : results.data && !stale ? (
        <Text variant="small" tone="muted">
          {searching ? s.inviteNone : s.inviteNoConnections}
        </Text>
      ) : null}
      {error ? <Notice tone="warning" body={error} /> : null}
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
});
