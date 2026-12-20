import Head from 'expo-router/head';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { inquiryFormUrl } from '@/components/Inquiry';
import { TallyEmbed } from '@/components/TallyEmbed';
import { Screen, Skeleton, TopBar } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { strings } from '@/lib/strings';
import type { AvailabilityPlan } from '@/lib/tally';
import { spacing } from '@/lib/theme';

/**
 * Web: the "Send a request" form embedded in the app, so the header and back navigation stay.
 * The query params share the form's hidden-field names because Tally's embed script forwards the
 * page's query string into the form.
 */
export default function RequestScreen() {
  const params = useLocalSearchParams<{
    place_id?: string;
    place_slug?: string;
    place_name?: string;
    city?: string;
    form?: string;
    plan?: string;
  }>();
  const { user, ready } = useAuth();
  const form = params.form === 'availability' ? 'availability' : 'reach_out';
  const s = form === 'availability' ? strings.availability : strings.inquiry;
  const name = params.place_name ?? '';
  const subject = { id: params.place_id ?? null, slug: params.place_slug ?? '', name, city: params.city ?? null };

  return (
    <Screen>
      <Head>
        <title>{`${s.cta}${name ? ` · ${name}` : ''} · Cosurfing`}</title>
        <meta name="robots" content="noindex" />
      </Head>
      <TopBar title={s.cta} />
      {ready ? (
        <TallyEmbed url={inquiryFormUrl(form, subject, user, (params.plan as AvailabilityPlan | undefined) ?? null)} title={s.cta} />
      ) : (
        <View style={styles.loading}>
          <Skeleton height={20} width="40%" />
          <Skeleton height={44} />
          <Skeleton height={20} width="40%" />
          <Skeleton height={44} />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: {
    gap: spacing.md,
    paddingTop: spacing.md,
  },
});
