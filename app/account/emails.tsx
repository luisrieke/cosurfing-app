import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { RequireAuth } from '@/components/RequireAuth';
import { Icon, type IconName, Notice, Screen, Section, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { type EmailPreferenceKind, getEmailPreferences, setEmailPreference } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

export default function EmailSettingsRoute() {
  return (
    <RequireAuth title={strings.emailSettings.title} message={strings.auth.title} redirect="/account/emails">
      <EmailSettingsScreen />
    </RequireAuth>
  );
}

type TypeKind = Exclude<EmailPreferenceKind, 'all'>;

const GROUPS: { title: string; items: { kind: TypeKind; icon: IconName }[] }[] = [
  {
    title: strings.emailSettings.social,
    items: [
      { kind: 'new_follower', icon: 'user-plus' },
      { kind: 'trip_invite', icon: 'globe' },
      { kind: 'review_invite', icon: 'message-square' },
    ],
  },
  {
    title: strings.emailSettings.contributions,
    items: [
      { kind: 'review_live', icon: 'check-circle' },
      { kind: 'visit_prompt', icon: 'star' },
      { kind: 'impact_digest', icon: 'bar-chart-2' },
    ],
  },
];

function EmailSettingsScreen() {
  const router = useRouter();
  const { user, refresh } = useAuth();
  const prefs = useQuery(`email-preferences:${user?.id}`, getEmailPreferences, Boolean(user));
  const [overrides, setOverrides] = useState<Partial<Record<EmailPreferenceKind, boolean>>>({});
  const [error, setError] = useState<string | null>(null);

  const value = (kind: EmailPreferenceKind) => overrides[kind] ?? prefs.data?.[kind] ?? false;
  const paused = !value('all');

  const toggle = async (kind: EmailPreferenceKind, enabled: boolean) => {
    setError(null);
    setOverrides((o) => ({ ...o, [kind]: enabled }));
    try {
      await setEmailPreference(kind, enabled);
      await prefs.refetch();
      setOverrides((o) => {
        const next = { ...o };
        delete next[kind];
        return next;
      });
      // visit_prompt and impact_digest share the consent flag shown on the account page.
      if (kind === 'visit_prompt' || kind === 'impact_digest') await refresh();
    } catch {
      setOverrides((o) => ({ ...o, [kind]: !enabled }));
      setError(strings.emailSettings.saveFailed);
    }
  };

  return (
    <Screen>
      <Head>
        <title>{`${strings.emailSettings.title} · Cosurfing`}</title>
      </Head>
      <TopBar title={strings.emailSettings.title} onBack={() => (router.canGoBack() ? router.back() : router.replace('/account'))} />

      <Text variant="small" tone="muted">
        {strings.emailSettings.intro}
      </Text>
      {error ? <Notice tone="danger" body={error} /> : null}

      {prefs.loading && !prefs.data ? (
        <Skeleton height={240} />
      ) : prefs.error ? (
        <Notice tone="danger" body={prefs.error.message} />
      ) : (
        <>
          <View style={styles.list}>
            <ToggleRow
              icon="pause-circle"
              title={strings.emailSettings.pauseAll}
              hint={strings.emailSettings.pauseAllHint}
              value={paused}
              onChange={(on) => void toggle('all', !on)}
            />
          </View>
          {GROUPS.map((group) => (
            <Section key={group.title} title={group.title}>
              <View style={styles.list}>
                {group.items.map((item) => (
                  <ToggleRow
                    key={item.kind}
                    icon={item.icon}
                    title={strings.emailSettings.types[item.kind].title}
                    hint={strings.emailSettings.types[item.kind].hint}
                    value={!paused && value(item.kind)}
                    disabled={paused}
                    onChange={(on) => void toggle(item.kind, on)}
                  />
                ))}
              </View>
            </Section>
          ))}
        </>
      )}
    </Screen>
  );
}

function ToggleRow({
  icon,
  title,
  hint,
  value,
  disabled,
  onChange,
}: {
  icon: IconName;
  title: string;
  hint: string;
  value: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={[styles.row, disabled && styles.disabled]}>
      <Icon name={icon} size={20} color={colors.text} />
      <View style={styles.rowText}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="small" tone="muted">
          {hint}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: colors.bgMuted, true: colors.text }}
        thumbColor="#FFFFFF"
        ios_backgroundColor={colors.bgMuted}
        accessibilityLabel={title}
      />
    </View>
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
  rowText: {
    flex: 1,
    gap: 2,
  },
  disabled: {
    opacity: 0.45,
  },
});
