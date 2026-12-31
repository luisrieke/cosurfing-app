import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { RequireAuth } from '@/components/RequireAuth';
import { Button, Card, Input, Notice, Screen, Section, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { env } from '@/lib/env';
import { formatDate } from '@/lib/format';
import { createMcpKey, deleteMcpKey, getMcpKeys } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

const s = strings.mcp;

export default function McpRoute() {
  return (
    <RequireAuth title={s.title} message={strings.auth.title} redirect="/account/mcp">
      <McpScreen />
    </RequireAuth>
  );
}

function McpScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const url = `${env.siteUrl.replace(/\/$/, '')}/mcp`;
  const keys = useQuery(`mcp-keys:${user?.id}`, getMcpKeys, Boolean(user));
  const [name, setName] = useState('');
  const [newKey, setNewKey] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      setNewKey(await createMcpKey(name));
      setName('');
      await keys.refetch();
    } catch (e) {
      setError(e instanceof Error && e.message.includes('too_many_keys') ? s.tooMany : s.createFailed);
    } finally {
      setCreating(false);
    }
  };

  const remove = async (id: string) => {
    setDeleting(true);
    setError(null);
    try {
      await deleteMcpKey(id);
      setConfirmId(null);
      await keys.refetch();
    } catch {
      setError(s.deleteFailed);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Screen>
      <Head>
        <title>{`${s.title} · Cosurfing`}</title>
      </Head>
      <TopBar title={s.title} onBack={() => (router.canGoBack() ? router.back() : router.replace('/account'))} />

      <Text tone="muted">{s.intro}</Text>

      <Section title={s.connect}>
        <CopyField label={s.urlLabel} value={url} />
        <Text variant="small" tone="muted">
          {s.connectHint}
        </Text>
      </Section>

      <Section title={s.keys}>
        <Text variant="small" tone="muted">
          {s.keysHint}
        </Text>
        {error ? <Notice tone="danger" body={error} /> : null}

        {newKey ? (
          <Card style={styles.card}>
            <Text variant="bodyStrong">{s.newKeyTitle}</Text>
            <Text variant="small" tone="muted">
              {s.newKeyHint}
            </Text>
            <CopyField label={s.headerLabel} value={`Authorization: Bearer ${newKey}`} />
            <CopyField
              label={s.claudeCodeLabel}
              value={`claude mcp add --transport http cosurfing ${url} --header "Authorization: Bearer ${newKey}"`}
            />
            <Button title={strings.common.done} variant="secondary" size="sm" onPress={() => setNewKey(null)} style={styles.selfStart} />
          </Card>
        ) : (
          <View style={styles.form}>
            <Input label={s.nameLabel} value={name} onChangeText={setName} placeholder={s.namePlaceholder} maxLength={40} />
            <Button title={s.create} icon="plus" size="sm" loading={creating} onPress={() => void create()} style={styles.selfStart} />
          </View>
        )}

        {keys.loading && !keys.data ? (
          <Skeleton height={64} />
        ) : keys.error ? (
          <Notice tone="danger" body={keys.error.message} />
        ) : keys.data && keys.data.length > 0 ? (
          <View style={styles.list}>
            {keys.data.map((k) => (
              <View key={k.id} style={styles.row}>
                <View style={styles.rowText}>
                  <Text variant="bodyStrong">{k.name}</Text>
                  <Text variant="small" tone="muted">
                    {`…${k.hint} · ${k.last_used_at ? s.lastUsed(formatDate(k.last_used_at)) : s.neverUsed}`}
                  </Text>
                </View>
                {confirmId === k.id ? (
                  <>
                    <Button title={s.deleteConfirm} variant="danger" size="sm" loading={deleting} onPress={() => void remove(k.id)} />
                    <Button title={strings.common.cancel} variant="ghost" size="sm" disabled={deleting} onPress={() => setConfirmId(null)} />
                  </>
                ) : (
                  <Button title={s.delete} variant="ghost" size="sm" disabled={deleting} onPress={() => setConfirmId(k.id)} />
                )}
              </View>
            ))}
          </View>
        ) : null}
      </Section>
    </Screen>
  );
}

/** Selectable text, with a copy button where the browser offers a clipboard. */
function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const canCopy = Platform.OS === 'web' && typeof navigator !== 'undefined' && Boolean(navigator.clipboard);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The text stays selectable.
    }
  };
  return (
    <View style={styles.field}>
      <Text variant="smallStrong">{label}</Text>
      <View style={styles.fieldRow}>
        <Text variant="small" selectable style={styles.value}>
          {value}
        </Text>
        {canCopy ? <Button title={copied ? s.copied : s.copy} variant="secondary" size="sm" onPress={() => void copy()} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
  },
  form: {
    gap: spacing.md,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  field: {
    gap: spacing.xs,
  },
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.bgMuted,
  },
  value: {
    flex: 1,
    minWidth: 0,
    // Long addresses and keys have no spaces to break at.
    ...(Platform.OS === 'web' ? ({ overflowWrap: 'anywhere' } as object) : null),
  },
  list: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
});
