import { StyleSheet, View } from 'react-native';

import { InquiryButton } from '@/components/Inquiry';
import { ExternalLink, Text } from '@/components/ui';
import { dayPassLabel, formatMoney } from '@/lib/format';
import { strings } from '@/lib/strings';
import type { AvailabilityPlan } from '@/lib/tally';
import { colors, radius, spacing } from '@/lib/theme';
import type { City, Place } from '@/lib/types';

type RowKey = keyof typeof strings.availability.rows;

interface PriceRow {
  key: RowKey;
  price: string;
  per: string | null;
  plan: AvailabilityPlan;
}

const PLAN: Record<RowKey, AvailabilityPlan> = {
  day_pass: 'Day pass',
  flex_desk_month: 'Flex desk',
  fixed_desk_month: 'Fixed desk',
  private_office_month: 'Private office',
  meeting_room_hour: 'Meeting room',
};

/** Prices the coworking lists on its website (web_facts), cheapest plan first within each period. */
export function coworkingPriceRows(place: Place): PriceRow[] {
  const s = strings.availability;
  const wf = place.web_facts ?? {};
  const rows: PriceRow[] = [];
  const day = dayPassLabel(place.day_pass_price_cents, wf.day_pass);
  if (day) rows.push({ key: 'day_pass', price: day, per: day === strings.place.dayPassFree ? null : s.per.day, plan: PLAN.day_pass });
  for (const key of ['flex_desk_month', 'fixed_desk_month', 'private_office_month'] as const) {
    const v = wf[key]?.value;
    if (v) rows.push({ key, price: formatMoney(v.amount, v.currency), per: s.per.month, plan: PLAN[key] });
  }
  const room = wf.meeting_room_hour?.value;
  if (room) rows.push({ key: 'meeting_room_hour', price: formatMoney(room.amount, room.currency), per: s.per.hour, plan: PLAN.meeting_room_hour });
  return rows;
}

/** The website page the prices were read from, for the "check on the website" link. */
function priceSource(place: Place): string | null {
  const wf = place.web_facts ?? {};
  return (wf.flex_desk_month ?? wf.fixed_desk_month ?? wf.private_office_month ?? wf.day_pass ?? wf.meeting_room_hour)?.url ?? null;
}

/**
 * "Interested in this space?" card on coworking pages: the prices from the venue's website and the
 * "Check availability" form, which goes to the venue's email with a copy to the Cosurfing team.
 */
export function CoworkingPrices({ place }: { place: Place & { city: City } }) {
  const s = strings.availability;
  const rows = coworkingPriceRows(place);
  const source = priceSource(place);
  const subject = { id: place.id, slug: place.slug, name: place.name, city: place.city.name };
  // Preselect the cheapest monthly plan if there is one, else the day pass.
  const plan = rows.find((r) => r.key.endsWith('_month'))?.plan ?? rows[0]?.plan ?? null;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text variant="heading">{s.title}</Text>
        <Text variant="small" tone="muted">
          {s.intro}
        </Text>
      </View>

      {rows.length > 0 ? (
        <View style={styles.table}>
          {rows.map((r, i) => (
            <View key={r.key} style={[styles.row, i > 0 && styles.rowBorder]}>
              <Text variant="small" tone="muted" style={styles.label}>
                {s.rows[r.key]}
              </Text>
              <Text variant="caption" tone="faint">
                {r.key === 'day_pass' ? '' : s.from}
              </Text>
              <Text variant="bodyStrong">{r.price}</Text>
              {r.per ? (
                <Text variant="caption" tone="muted">
                  {r.per}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : (
        <Text variant="small" tone="muted">
          {s.none}
        </Text>
      )}

      <InquiryButton subject={subject} form="availability" plan={plan} />

      {rows.length > 0 ? (
        <View style={styles.foot}>
          <Text variant="caption" tone="faint">
            {s.source}
          </Text>
          {source ? <ExternalLink url={source} label={s.sourceLink} /> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  head: {
    gap: spacing.xs,
  },
  table: {
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgMuted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
  },
  rowBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
  },
  label: {
    flex: 1,
  },
  foot: {
    gap: spacing.xs,
  },
});
