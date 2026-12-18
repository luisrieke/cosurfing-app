import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Input, Notice } from '@/components/ui';
import { adminSetLocalGuide } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

/** Grants Local Guide and sends the thank-you email with an editable, prefilled personal message. */
export function MakeGuideForm({ userId, onDone, onCancel }: { userId: string; onDone: () => void; onCancel: () => void }) {
  const a = strings.admin.members;
  const [message, setMessage] = useState(a.defaultMessage);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const grant = async () => {
    if (message.trim().length < 3) {
      setError(a.needMessage);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await adminSetLocalGuide(userId, message.trim());
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.compose}>
      <Input label={a.messageLabel} hint={a.messageHint} value={message} onChangeText={setMessage} multiline maxLength={2000} />
      <View style={styles.actions}>
        <Button title={a.confirm} size="sm" icon="send" loading={busy} onPress={() => void grant()} />
        <Button title={a.cancel} size="sm" variant="ghost" onPress={onCancel} disabled={busy} />
      </View>
      {error ? <Notice tone="danger" body={error} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  compose: {
    gap: spacing.sm,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
});
