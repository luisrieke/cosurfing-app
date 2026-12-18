import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Icon, Text } from '@/components/ui';
import { flagEmoji, formatTripDates, splitTrips, todayIso, tripPlace } from '@/lib/social';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { ProfileTrip } from '@/lib/types';

function TripRow({ trip, highlight }: { trip: ProfileTrip; highlight?: boolean }) {
  const router = useRouter();
  const flag = flagEmoji(trip.country_code);
  const content = (
    <>
      <View style={[styles.flag, highlight && styles.flagNow]}>
        {flag ? <Text style={styles.flagText}>{flag}</Text> : <Icon name="globe" size={20} color={colors.textMuted} />}
      </View>
      <View style={styles.text}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {tripPlace(trip)}
        </Text>
        <Text variant="small" tone="muted">
          {formatTripDates(trip.starts_on, trip.ends_on)}
        </Text>
        {trip.note ? (
          <Text variant="small" numberOfLines={2}>
            {trip.note}
          </Text>
        ) : null}
      </View>
      {trip.city_slug ? <Icon name="chevron-right" size={18} color={colors.textFaint} /> : null}
    </>
  );
  if (!trip.city_slug) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      onPress={() => router.push(`/${trip.city_slug}`)}
      accessibilityRole="link"
      accessibilityLabel={strings.profile.openCity(trip.name)}
    >
      {content}
    </Pressable>
  );
}

function Group({ title, trips, highlight }: { title: string; trips: ProfileTrip[]; highlight?: boolean }) {
  if (trips.length === 0) return null;
  return (
    <View style={styles.group}>
      <Text variant="smallStrong" tone="muted" style={styles.groupTitle}>
        {title.toUpperCase()}
      </Text>
      {trips.map((t) => (
        <TripRow key={t.id} trip={t} highlight={highlight} />
      ))}
    </View>
  );
}

export function TravelsTab({
  trips,
  own,
  signedIn,
  onAdd,
  onEdit,
  onSignUp,
}: {
  trips: ProfileTrip[];
  own: boolean;
  signedIn: boolean;
  onAdd: () => void;
  onEdit: () => void;
  onSignUp: () => void;
}) {
  if (!signedIn) {
    return (
      <View style={styles.empty}>
        <Icon name="lock" size={22} color={colors.textMuted} />
        <Text tone="muted" align="center">
          {strings.profile.signInToSeeTravels}
        </Text>
        <Button title={strings.common.signIn} size="sm" onPress={onSignUp} style={styles.center} />
      </View>
    );
  }
  const { now, upcoming, past } = splitTrips(trips, todayIso());
  return (
    <View style={styles.wrap}>
      {own ? (
        <View style={styles.actions}>
          <Button title={strings.profile.addTrip} icon="plus" variant="secondary" size="sm" onPress={onAdd} />
          {trips.length > 0 ? <Button title={strings.profile.editTrips} icon="edit-2" variant="ghost" size="sm" onPress={onEdit} /> : null}
        </View>
      ) : null}
      {trips.length === 0 ? (
        <View style={styles.empty}>
          <Icon name="globe" size={22} color={colors.textMuted} />
          <Text tone="muted" align="center">
            {own ? strings.profile.emptyTravelsOwn : strings.profile.emptyTravels}
          </Text>
        </View>
      ) : null}
      <Group title={strings.profile.travelsNow} trips={now} highlight />
      <Group title={strings.profile.travelsUpcoming} trips={upcoming} />
      <Group title={strings.profile.travelsPast} trips={past} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.lg,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  center: {
    alignSelf: 'center',
  },
  group: {
    gap: spacing.xs,
  },
  groupTitle: {
    letterSpacing: 0.6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  pressed: {
    backgroundColor: colors.bgMuted,
  },
  flag: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgMuted,
  },
  flagNow: {
    borderWidth: 2,
    borderColor: colors.accent,
  },
  flagText: {
    fontSize: 22,
    lineHeight: 28,
  },
  text: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  empty: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
  },
});
