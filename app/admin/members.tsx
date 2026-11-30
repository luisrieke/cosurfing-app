import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { AdminShell } from '@/components/admin/AdminShell';
import { UserAvatar } from '@/components/UserBadge';
import { Badge, Button, Card, Chip, Input, Notice, Skeleton, Text } from '@/components/ui';
import { useNow } from '@/hooks/useNow';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { adminGetMembers, adminRemoveLocalGuide, adminSetLocalGuide, type AdminMember } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

type Filter = 'new' | 'guides' | 'all';

const NEW_DAYS = 7;

function confirm(message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: strings.admin.members.removeGuide, style: 'destructive', onPress: onYes },
  ]);
}

function isGuide(m: AdminMember): boolean {
  return m.guide !== null;
}

export default function AdminMembers() {
  const { isAdmin, user } = useAuth();
  const a = strings.admin.members;
  const members = useQuery(`admin-members:${user?.id}`, () => adminGetMembers(500), isAdmin);
  const [filter, setFilter] = useState<Filter>('new');
  const [done, setDone] = useState<string | null>(null);

  const list = (members.data ?? []).filter((m) => (filter === 'all' ? true : filter === 'guides' ? isGuide(m) : !isGuide(m)));

  return (
    <AdminShell title={a.title}>
      <Head>
        <title>New members · Admin · Cosurfing</title>
      </Head>
      <Text tone="muted">{a.hint}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        <Chip label={a.filterNew} selected={filter === 'new'} onPress={() => setFilter('new')} />
        <Chip label={a.filterGuides} selected={filter === 'guides'} onPress={() => setFilter('guides')} />
        <Chip label={a.filterAll} selected={filter === 'all'} onPress={() => setFilter('all')} />
      </ScrollView>
      {done ? <Notice tone="success" body={done} /> : null}
      {members.error ? <Notice tone="danger" body={members.error.message} /> : null}
      {members.loading && !members.data ? (
        <Skeleton height={120} />
      ) : list.length === 0 ? (
        <Text tone="muted">{a.empty}</Text>
      ) : (
        list.map((m) => (
          <MemberCard
            key={m.user_id}
            member={m}
            onChanged={(message) => {
              setDone(message);
              void members.refetch(true);
            }}
          />
        ))
      )}
    </AdminShell>
  );
}

function MemberCard({ member: m, onChanged }: { member: AdminMember; onChanged: (message: string | null) => void }) {
  const router = useRouter();
  const a = strings.admin.members;
  const now = useNow().getTime();
  const [composing, setComposing] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name = m.display_name?.trim() || null;
  const label = name ?? m.email ?? a.noName;
  const isNew = now - new Date(m.joined_at).getTime() < NEW_DAYS * 24 * 60 * 60 * 1000;

  const open = () => {
    setMessage(a.defaultMessage(name));
    setError(null);
    setComposing(true);
  };

  const grant = async () => {
    if (message.trim().length < 3) {
      setError(a.needMessage);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await adminSetLocalGuide(m.user_id, message.trim());
      setComposing(false);
      onChanged(a.done(label));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    confirm(a.removeConfirm(label), async () => {
      setBusy(true);
      setError(null);
      try {
        await adminRemoveLocalGuide(m.user_id);
        onChanged(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    });

  return (
    <Card style={styles.card}>
      <View style={styles.head}>
        <UserAvatar name={label} path={m.avatar_path} size={40} />
        <View style={styles.flex}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {label}
          </Text>
          {name && m.email ? (
            <Text variant="small" tone="muted" numberOfLines={1}>
              {m.email}
            </Text>
          ) : null}
          <Text variant="small" tone="muted">
            {[a.joined(formatDate(m.joined_at)), m.city_name].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View style={styles.badges}>
          {isNew ? <Badge label={a.newBadge} tone="accent" /> : null}
          {m.guide === 'manual' ? <Badge label={a.guideManual} tone="success" /> : null}
          {m.guide === 'earned' ? <Badge label={a.guideEarned} tone="success" /> : null}
          {!m.guide && m.guide_revoked ? <Badge label={a.guideRevoked} tone="neutral" /> : null}
        </View>
      </View>

      <Text variant="small">
        {a.contributions(m.reviews, m.photos)} · {strings.admin.guides.points(m.points, 0)}
      </Text>
      {m.points_pending > 0 ? (
        <Text variant="small" tone="accent">
          {a.pending(m.points_pending)}
        </Text>
      ) : null}
      {m.welcome_status === 'sent' && m.welcome_at ? (
        <Text variant="small" tone="muted">
          {a.welcomeSent(formatDate(m.welcome_at))}
        </Text>
      ) : m.welcome_status === 'queued' ? (
        <Text variant="small" tone="muted">
          {a.welcomeQueued}
        </Text>
      ) : m.welcome_status === 'failed' ? (
        <Text variant="small" tone="danger">
          {a.welcomeFailed(m.welcome_error)}
        </Text>
      ) : null}

      {composing ? (
        <View style={styles.compose}>
          <Input label={a.messageLabel} hint={a.messageHint} value={message} onChangeText={setMessage} multiline maxLength={2000} />
          <View style={styles.actions}>
            <Button title={a.confirm} size="sm" icon="send" loading={busy} onPress={() => void grant()} />
            <Button title={a.cancel} size="sm" variant="ghost" onPress={() => setComposing(false)} disabled={busy} />
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          {m.guide !== 'manual' ? <Button title={a.makeGuide} size="sm" icon="award" onPress={open} disabled={busy} /> : null}
          {m.guide ? <Button title={a.removeGuide} size="sm" variant="ghost" icon="x" onPress={remove} loading={busy} /> : null}
          <Button title={a.profile} size="sm" variant="ghost" icon="external-link" onPress={() => router.push(`/u/${m.user_id}`)} />
        </View>
      )}
      {error ? <Notice tone="danger" body={error} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  filters: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  card: {
    gap: spacing.sm,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
  },
  badges: {
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  compose: {
    gap: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
