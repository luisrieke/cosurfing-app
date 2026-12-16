import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Linking, Platform, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { Button, Icon, type IconName, Text } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { env } from '@/lib/env';
import { strings } from '@/lib/strings';
import { inquiryFormParams, tallyUrl } from '@/lib/tally';
import { colors, radius, spacing } from '@/lib/theme';

export interface InquirySubject {
  id?: string | null;
  slug: string;
  name: string;
  city?: string | null;
}

/**
 * The main way to contact a place, host or pop-up: a request form that reaches the Cosurfing team
 * first, so bookings stay in the app. Direct contact details sit behind `ContactDisclosure`.
 */
export function InquiryButton({
  subject,
  variant = 'primary',
  hint = true,
  style,
}: {
  subject: InquirySubject;
  variant?: 'primary' | 'secondary';
  hint?: boolean;
  style?: ViewStyle;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const open = () => {
    if (Platform.OS === 'web') {
      const { email: _email, user_id: _userId, ...params } = inquiryFormParams(subject, null);
      router.push({ pathname: '/request', params: Object.fromEntries(Object.entries(params).filter(([, v]) => v)) });
    } else {
      void Linking.openURL(tallyUrl(env.reachOutFormUrl, inquiryFormParams(subject, user)));
    }
  };
  return (
    <View style={[styles.cta, style]}>
      <Button
        title={strings.inquiry.cta}
        icon="send"
        size="lg"
        variant={variant}
        fullWidth
        onPress={open}
        accessibilityLabel={`${strings.inquiry.cta}: ${subject.name}`}
      />
      {hint ? (
        <Text variant="caption" tone="muted">
          {strings.inquiry.hint}
        </Text>
      ) : null}
    </View>
  );
}

export interface ContactRow {
  key: string;
  icon: IconName;
  label: string;
  value: string;
  url: string;
}

export function ContactRows({ rows }: { rows: ContactRow[] }) {
  return (
    <View style={styles.rows}>
      {rows.map((r) => (
        <Pressable
          key={r.key}
          onPress={() => void Linking.openURL(r.url)}
          accessibilityRole="link"
          accessibilityLabel={`${r.label}: ${r.value}`}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <Icon name={r.icon} size={14} color={colors.textMuted} />
          <Text variant="caption" tone="muted" style={styles.label}>
            {r.label}
          </Text>
          <Text variant="caption" style={styles.value} numberOfLines={2}>
            {r.value}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A quiet "show contact details" link; the details only render once it is opened. */
export function ContactDisclosure({ children, onOpen }: { children: ReactNode; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const toggle = () => {
    if (!open) onOpen?.();
    setOpen(!open);
  };
  return (
    <View style={styles.disclosure}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={6}
        style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
      >
        <Text variant="caption" tone="faint">
          {open ? strings.inquiry.hideContacts : strings.inquiry.showContacts}
        </Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={12} color={colors.textFaint} />
      </Pressable>
      {open ? <View style={styles.details}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cta: {
    gap: spacing.xs,
  },
  disclosure: {
    gap: spacing.sm,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
  },
  details: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rows: {
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  label: {
    width: 72,
  },
  value: {
    flex: 1,
  },
  pressed: {
    opacity: 0.6,
  },
});
