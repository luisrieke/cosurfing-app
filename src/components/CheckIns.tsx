import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { SignupGate } from '@/components/SignupGate';
import { Button, Chip, Icon, Input, Notice, Section, Skeleton, Text } from '@/components/ui';
import { ProfileLink, UserAvatar } from '@/components/UserBadge';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import {
  addDays,
  checkInInputError,
  countPeople,
  formatCheckInDates,
  groupCheckIns,
  type CheckIn,
  type CheckInInput,
  type CheckInWhen,
} from '@/lib/checkIns';
import { signUpHref } from '@/lib/funnel';
import { deleteCheckIn, getCheckIns, saveCheckIn, type CheckInTarget } from '@/lib/queries';
import { localIsoDate } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const s = strings.checkIns;

function confirmRemove(onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(s.confirmRemove)) onYes();
    return;
  }
  Alert.alert(s.confirmRemove, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: s.remove, style: 'destructive', onPress: onYes },
  ]);
}

/**
 * "Who's been here" on a place, "Who's going" on a pop-up: members add the dates they stayed or will
 * stay, grouped into here now, going and been here. Visitors without an account see the counts only.
 */
export function CheckIns({
  target,
  retreatDates,
  disabled,
}: {
  target: CheckInTarget;
  /** For a pop-up: its dates, offered as the default stay. */
  retreatDates?: { starts_on: string; ends_on: string };
  /** Unlisted places and hidden pop-ups take no new check-ins. */
  disabled?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useAuth();
  const today = localIsoDate(useNow());
  const targetKey = 'placeId' in target ? `place:${target.placeId}` : `retreat:${target.retreatId}`;
  const query = useQuery(`check-ins:${targetKey}:${user?.id ?? ''}`, () => getCheckIns(target));
  const [editing, setEditing] = useState<{ id: string | null; input: CheckInInput } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRetreat = Boolean(retreatDates);
  const items = query.data ?? [];
  const groups = groupCheckIns(items, today);
  const own = items.filter((c) => c.is_own);
  // A pop-up takes one check-in per person; a place can be visited again and again.
  const ownRetreat = isRetreat ? own[0] : undefined;
  const retreatEnded = retreatDates ? retreatDates.ends_on < today : false;

  const startNew = () => {
    if (!user) {
      router.push(signUpHref(pathname));
      return;
    }
    setError(null);
    if (ownRetreat) {
      setEditing({ id: ownRetreat.id, input: { starts_on: ownRetreat.starts_on, ends_on: ownRetreat.ends_on, note: ownRetreat.note ?? '' } });
      return;
    }
    setEditing({
      id: null,
      input: retreatDates ? { ...retreatDates, note: '' } : { starts_on: today, ends_on: today, note: '' },
    });
  };

  const edit = (c: CheckIn) => {
    setError(null);
    setEditing({ id: c.id, input: { starts_on: c.starts_on, ends_on: c.ends_on, note: c.note ?? '' } });
  };

  const save = async () => {
    if (!editing || !user) return;
    const problem = checkInInputError(editing.input, today);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveCheckIn(user.id, target, editing.input, editing.id);
      setEditing(null);
      await query.refetch(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setSaving(false);
    }
  };

  const remove = (c: CheckIn) =>
    confirmRemove(async () => {
      setError(null);
      try {
        await deleteCheckIn(c.id);
        if (editing?.id === c.id) setEditing(null);
        await query.refetch(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
      }
    });

  const actionTitle = isRetreat
    ? ownRetreat
      ? s.edit
      : retreatEnded
        ? s.checkInRetreatPast
        : s.checkInRetreat
    : own.length > 0
      ? s.addStay
      : s.checkIn;

  const setField = (key: keyof CheckInInput, value: string) =>
    setEditing((e) => (e ? { ...e, input: { ...e.input, [key]: value } } : e));
  const setRange = (starts_on: string, ends_on: string) =>
    setEditing((e) => (e ? { ...e, input: { ...e.input, starts_on, ends_on } } : e));

  const summary = s.summary(countPeople(groups.now), countPeople(groups.upcoming), countPeople(groups.past));

  return (
    <Section
      title={isRetreat ? s.retreatTitle : s.placeTitle}
      right={
        !disabled && !editing ? <Button title={actionTitle} size="sm" variant="secondary" icon="calendar" onPress={startNew} /> : undefined
      }
    >
      {editing ? (
        <View style={styles.form}>
          <Text variant="bodyStrong">{s.formTitle}</Text>
          <View style={styles.chips}>
            {retreatDates ? (
              <Chip label={s.retreatDates} onPress={() => setRange(retreatDates.starts_on, retreatDates.ends_on)} />
            ) : null}
            <Chip label={s.today} onPress={() => setRange(today, today)} />
            <Chip label={s.thisWeek} onPress={() => setRange(today, addDays(today, 6))} />
            <Chip label={s.twoWeeks} onPress={() => setRange(today, addDays(today, 13))} />
          </View>
          <View style={styles.dates}>
            <View style={styles.dateField}>
              <Input
                label={s.startsOn}
                placeholder={s.datePlaceholder}
                value={editing.input.starts_on}
                onChangeText={(v) => setField('starts_on', v)}
                autoCapitalize="none"
                inputMode="numeric"
              />
            </View>
            <View style={styles.dateField}>
              <Input
                label={s.endsOn}
                placeholder={s.datePlaceholder}
                value={editing.input.ends_on}
                onChangeText={(v) => setField('ends_on', v)}
                autoCapitalize="none"
                inputMode="numeric"
              />
            </View>
          </View>
          <Input
            label={s.note}
            optional
            placeholder={s.notePlaceholder}
            value={editing.input.note}
            onChangeText={(v) => setField('note', v)}
            maxLength={280}
          />
          {error ? <Notice tone="danger" body={error} /> : null}
          <View style={styles.formActions}>
            <Button title={s.save} icon="check" onPress={() => void save()} loading={saving} />
            <Button title={strings.common.cancel} variant="ghost" onPress={() => setEditing(null)} />
          </View>
        </View>
      ) : error ? (
        <Notice tone="danger" body={error} />
      ) : null}

      {query.loading && !query.data ? (
        <Skeleton height={64} />
      ) : query.error ? (
        <Notice tone="danger" body={query.error.message} />
      ) : items.length === 0 ? (
        <Text tone="muted">{isRetreat ? s.emptyRetreat : s.empty}</Text>
      ) : !user ? (
        <>
          <Text variant="small" tone="muted">
            {summary}
          </Text>
          <SignupGate compact title={s.lockedTitle(countPeople(items))} body={s.lockedBody} />
        </>
      ) : (
        <View style={styles.groups}>
          {(['now', 'upcoming', 'past'] as CheckInWhen[]).map((when) =>
            groups[when].length > 0 ? (
              <View key={when} style={styles.group}>
                <Text variant="smallStrong" tone={when === 'now' ? 'accent' : undefined}>
                  {s[when]} · {countPeople(groups[when])}
                </Text>
                {groups[when].map((c) => (
                  <CheckInRow key={c.id} item={c} onEdit={() => edit(c)} onRemove={() => remove(c)} />
                ))}
              </View>
            ) : null,
          )}
        </View>
      )}
    </Section>
  );
}

function CheckInRow({ item, onEdit, onRemove }: { item: CheckIn; onEdit: () => void; onRemove: () => void }) {
  const name = item.is_own ? s.you : (item.display_name ?? 'Cosurfer');
  return (
    <View style={styles.row}>
      <ProfileLink userId={item.user_id}>
        <View style={styles.person}>
          <UserAvatar name={item.display_name ?? 'C'} path={item.avatar_path} size={32} />
          <View style={styles.personText}>
            <Text variant="smallStrong">{name}</Text>
            <Text variant="caption" tone="muted">
              {formatCheckInDates(item)}
            </Text>
          </View>
        </View>
      </ProfileLink>
      {item.note ? (
        <Text variant="small" style={styles.note}>
          {item.note}
        </Text>
      ) : null}
      {item.is_own ? (
        <View style={styles.rowActions}>
          <Pressable onPress={onEdit} hitSlop={8} accessibilityRole="button" accessibilityLabel={s.edit}>
            <Icon name="edit-3" size={16} color={colors.textMuted} />
          </Pressable>
          <Pressable onPress={onRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel={s.remove}>
            <Icon name="trash-2" size={16} color={colors.textMuted} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  dates: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  dateField: { flexGrow: 1, flexBasis: 140 },
  formActions: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  groups: { gap: spacing.md },
  group: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  personText: { gap: 2 },
  note: { flexBasis: '100%', paddingLeft: 32 + spacing.sm, color: colors.textMuted },
  rowActions: { flexDirection: 'row', gap: spacing.md, marginLeft: 'auto' },
});
