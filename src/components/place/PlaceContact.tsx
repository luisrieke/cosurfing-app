import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ContactDisclosure, type ContactRow, ContactRows, InquiryButton } from '@/components/Inquiry';
import { SignupGate } from '@/components/SignupGate';
import { Button, Section, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { hostFromUrl, liveWebsite, telUrl } from '@/lib/format';
import { getPlaceContacts } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { City, Place, PlaceContacts } from '@/lib/types';

function contactRows(place: Place, c: PlaceContacts | null): ContactRow[] {
  const s = strings.contact;
  const rows: ContactRow[] = [];
  if (c?.phone) rows.push({ key: 'phone', icon: 'phone', label: s.phone, value: c.phone, url: telUrl(c.phone) });
  if (c?.email) rows.push({ key: 'email', icon: 'mail', label: s.email, value: c.email, url: `mailto:${c.email}` });
  const website = liveWebsite(place);
  if (website) rows.push({ key: 'website', icon: 'globe', label: s.website, value: hostFromUrl(website), url: website });
  if (c?.instagram) {
    rows.push({ key: 'instagram', icon: 'instagram', label: s.instagram, value: `@${c.instagram}`, url: `https://www.instagram.com/${c.instagram}/` });
  }
  if (c?.facebook) {
    const path = c.facebook.replace(/^https?:\/\/([a-z-]+\.)?(facebook|fb)\.com\//i, '');
    rows.push({ key: 'facebook', icon: 'facebook', label: s.facebook, value: path || c.facebook, url: c.facebook });
  }
  if (c?.whatsapp) {
    rows.push({ key: 'whatsapp', icon: 'message-circle', label: s.whatsapp, value: `+${c.whatsapp}`, url: `https://wa.me/${c.whatsapp}` });
  }
  if (c?.tiktok) {
    rows.push({ key: 'tiktok', icon: 'music', label: s.tiktok, value: `@${c.tiktok}`, url: `https://www.tiktok.com/@${c.tiktok}` });
  }
  return rows;
}

/**
 * Last block of the place page: the request form up front, the venue's own contact details
 * folded away (and for signed-in users only).
 */
export function PlaceContact({ place, onSuggest }: { place: Place & { city: City }; onSuggest: () => void }) {
  const { user } = useAuth();
  const s = strings.contact;
  const [revealed, setRevealed] = useState(false);
  const query = useQuery(`contacts:${place.id}:${user?.id ?? ''}`, () => getPlaceContacts(place.id), Boolean(user) && revealed);
  const rows = contactRows(place, query.data ?? null);

  return (
    <Section title={s.title}>
      <View style={styles.card}>
        <InquiryButton
          subject={{ id: place.id, slug: place.slug, name: place.name, city: place.city.name }}
          form={place.category === 'coworking' ? 'availability' : 'reach_out'}
        />
        <ContactDisclosure onOpen={() => setRevealed(true)}>
          {!user ? (
            <SignupGate compact title={s.lockedTitle} body={s.lockedBody} />
          ) : query.loading ? (
            <View style={styles.rows}>
              <Skeleton height={16} width="60%" />
              <Skeleton height={16} width="45%" />
            </View>
          ) : rows.length > 0 ? (
            <>
              <ContactRows rows={rows} />
              <Text variant="caption" tone="faint">
                {s.body}
              </Text>
            </>
          ) : (
            <Text variant="caption" tone="muted">
              {s.empty}
            </Text>
          )}
          {user ? <Button title={s.suggest} icon="edit-3" variant="ghost" size="sm" onPress={onSuggest} /> : null}
        </ContactDisclosure>
      </View>
    </Section>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgSubtle,
  },
  rows: {
    gap: spacing.sm,
  },
});
