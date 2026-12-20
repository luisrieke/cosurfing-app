import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { Button, Icon, Text } from '@/components/ui';
import { reviewInvitePath, whatsAppShareUrl } from '@/lib/invites';
import { shareLink, siteLink } from '@/lib/share';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';

/**
 * Asks a member who reviewed a place to send a personal invite link to others who work there,
 * e.g. their coliving's WhatsApp group. The link opens /place/<slug>/invite/<their id>.
 */
export function InviteToReview({
  slug,
  placeName,
  inviterId,
  compact = false,
}: {
  slug: string;
  placeName: string;
  inviterId: string;
  /** A single button row, for the place page; the full card is for the thank-you screen. */
  compact?: boolean;
}) {
  const [note, setNote] = useState<string | null>(null);
  const r = strings.review;
  const url = siteLink(reviewInvitePath(slug, inviterId));
  const text = r.inviteShareText(placeName);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 2500);
    return () => clearTimeout(t);
  }, [note]);

  const share = async () => {
    const result = await shareLink(url, r.inviteShareTitle(placeName), text);
    if (result === 'copied') setNote(r.inviteCopied);
    else if (result === 'failed') setNote(r.inviteFailed);
  };
  const whatsApp = () => {
    void Linking.openURL(whatsAppShareUrl(text, url)).catch(() => setNote(r.inviteFailed));
  };

  const buttons = (
    <View style={styles.buttons}>
      <Button title={compact ? r.inviteCompact : r.inviteShare} icon="user-plus" variant={compact ? 'secondary' : 'primary'} size="sm" onPress={() => void share()} />
      <Button title={r.inviteWhatsApp} icon="message-circle" variant="ghost" size="sm" onPress={whatsApp} />
    </View>
  );
  const noteText = note ? (
    <Text variant="caption" tone="muted">
      {note}
    </Text>
  ) : null;

  if (compact) {
    return (
      <View style={styles.compact}>
        {buttons}
        {noteText}
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.iconWrap}>
          <Icon name="users" size={18} color={colors.accent} />
        </View>
        <Text variant="heading" style={styles.shrink}>
          {r.inviteTitle}
        </Text>
      </View>
      <Text variant="small" tone="muted">
        {r.inviteBody(placeName)}
      </Text>
      {buttons}
      {noteText}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.accentSoft,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shrink: {
    flexShrink: 1,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  compact: {
    gap: spacing.xs,
  },
});
