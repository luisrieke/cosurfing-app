import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RequireAuth } from '@/components/RequireAuth';
import { UserAvatar } from '@/components/UserBadge';
import { Button, Notice, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useBlocksVersion } from '@/hooks/useBlocksVersion';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDate } from '@/lib/format';
import { getMyBlocks, setUserBlock } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

export default function BlockedRoute() {
  return (
    <RequireAuth title={strings.blocks.listTitle} message={strings.auth.title} redirect="/account/blocked">
      <BlockedScreen />
    </RequireAuth>
  );
}

function BlockedScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const blocks = useQuery(`my-blocks:${user?.id}:${useBlocksVersion()}`, getMyBlocks, Boolean(user));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const unblock = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      await setUserBlock(id, false);
    } catch {
      setError(strings.blocks.failed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Head>
        <title>{`${strings.blocks.listTitle} · Cosurfing`}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <TopBar title={strings.blocks.listTitle} onBack={() => (router.canGoBack() ? router.back() : router.replace('/account'))} />
      <Text tone="muted">{strings.blocks.listHint}</Text>
      {error ? <Notice tone="danger" body={error} /> : null}
      {blocks.loading && !blocks.data ? (
        <Skeleton height={64} />
      ) : blocks.error ? (
        <Notice tone="danger" body={blocks.error.message} />
      ) : (blocks.data ?? []).length === 0 ? (
        <Text tone="muted">{strings.blocks.listEmpty}</Text>
      ) : (
        <View style={styles.list}>
          {blocks.data!.map((b) => (
            <View key={b.id} style={styles.row}>
              <UserAvatar name={b.display_name} path={b.avatar_path} size={40} />
              <View style={styles.text}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {b.display_name}
                </Text>
                <Text variant="caption" tone="muted">
                  {strings.blocks.since(formatDate(b.blocked_at))}
                </Text>
              </View>
              <Button title={strings.blocks.unblock} variant="secondary" size="sm" loading={busy === b.id} onPress={() => void unblock(b.id)} />
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  text: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
});
