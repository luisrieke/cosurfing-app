import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { type GridUpdate, HoursGridEditor } from '@/components/hours';
import { RequireAuth } from '@/components/RequireAuth';
import { Button, CategoryBadge, EmptyState, Notice, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import {
  compactLaptopWeek,
  DAY_KEYS,
  type DayKey,
  daysToRebuild,
  fullLaptopWeek,
  hasAnyHours,
  type HourGrid,
  hourGrid,
  isLaptopHours,
  isWeeklyHours,
  type LaptopDay,
  normalizeWeek,
  sameWeek,
  scheduleFromGrid,
  type WeeklyHours,
} from '@/lib/hours';
import { placeHref, withFrom } from '@/lib/mapReturn';
import { getMyFacts, getPlaceBySlug, savePlaceFacts } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { FactInput } from '@/lib/types';

export default function HoursRoute() {
  const { slug, from } = useLocalSearchParams<{ slug: string; from?: string }>();
  return (
    <RequireAuth title={strings.hours.editTitle} message={strings.hours.editSignIn} redirect={withFrom(`/place/${slug}/hours`, from)}>
      <HoursScreen key={slug} slug={slug!} />
    </RequireAuth>
  );
}

function HoursScreen({ slug }: { slug: string }) {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { user, isAdmin, isLocalGuide } = useAuth();
  const placeQuery = useQuery(`place:${slug}`, () => getPlaceBySlug(slug));
  const place = placeQuery.data ?? null;
  const myFactsQuery = useQuery(`my-facts:${place?.id}:${user?.id}`, () => getMyFacts(user!.id, place!.id), Boolean(place && user));
  const mine = myFactsQuery.data;

  const [grid, setGrid] = useState<HourGrid | null>(null);
  const [edited, setEdited] = useState<Set<DayKey>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const coliving = place?.category === 'coliving';
  const ownHours = Boolean(mine && isWeeklyHours(mine.opening_hours));
  const ownLaptop = Boolean(mine && isLaptopHours(mine.laptop_hours));
  // Start from the member's own answers, else what the place page shows.
  const baseHours: WeeklyHours | null =
    mine && isWeeklyHours(mine.opening_hours) ? normalizeWeek(mine.opening_hours) : place?.hours ? normalizeWeek(place.hours) : null;
  const baseLaptop: Record<DayKey, LaptopDay> =
    mine && isLaptopHours(mine.laptop_hours)
      ? fullLaptopWeek(mine.laptop_hours)
      : place?.laptop_hours
        ? fullLaptopWeek(place.laptop_hours)
        : place?.category === 'coworking'
          ? fullLaptopWeek(Object.fromEntries(DAY_KEYS.map((d) => [d, { mode: 'all' }])))
          : fullLaptopWeek(null);

  // State adjustment during render, once the place and the member's answers are loaded.
  if (!grid && place && mine !== undefined) {
    setGrid(hourGrid(baseHours, coliving ? null : compactLaptopWeek(baseLaptop), coliving ? 'cafe' : place.category));
  }

  const back = () => (router.canGoBack() ? router.back() : router.replace(placeHref(slug, from)));

  if (placeQuery.loading || (place && !grid && !myFactsQuery.error)) {
    return (
      <Screen>
        <TopBar title={strings.hours.editTitle} onBack={back} />
        <Skeleton height={28} width="60%" />
        <Skeleton height={320} />
      </Screen>
    );
  }
  if (!place || place.status !== 'published') {
    return (
      <Screen>
        <TopBar title={strings.hours.editTitle} onBack={back} />
        <EmptyState icon="map-pin" title={strings.place.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </Screen>
    );
  }

  const h = strings.hours;
  const he = h.editor;

  const change = (update: GridUpdate, days: DayKey[]) => {
    setGrid((g) => (g ? update(g) : g));
    setEdited((e) => {
      if (days.every((d) => e.has(d))) return e;
      const next = new Set(e);
      for (const d of days) next.add(d);
      return next;
    });
    setSaved(false);
    setError(null);
  };

  const submit = async (next: FactInput) => {
    setError(null);
    setBusy(true);
    try {
      await savePlaceFacts(place.id, next);
      await myFactsQuery.refetch(true);
      void placeQuery.refetch(true);
      setEdited(new Set());
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!mine || !grid) return;
    if (edited.size === 0) {
      setError(h.grid.nothingChanged);
      return;
    }
    const out = scheduleFromGrid(grid, daysToRebuild(edited, baseHours, baseLaptop), baseHours, baseLaptop);
    if (out.error) {
      const message = out.error.error === 'mixed_unknown' ? h.grid.mixedUnknown : (he.errors[out.error.error] ?? '');
      setError(he.invalidDay(h.dayLong[out.error.day], message));
      return;
    }

    const next: FactInput = { ...mine };
    delete next.opening_hours;
    delete next.laptop_hours;

    const hours = hasAnyHours(out.hours) ? normalizeWeek(out.hours) : null;
    // Unchanged prefilled hours are not an answer of the member's own.
    if (hours && (ownHours || !place.hours || !sameWeek(hours, place.hours))) {
      next.opening_hours = hours;
    } else if (!hours && !ownHours && typeof mine.opening_hours === 'string') {
      next.opening_hours = mine.opening_hours;
    }

    if (!coliving) {
      const laptop = compactLaptopWeek(out.laptop);
      if (laptop && (ownLaptop || JSON.stringify(laptop) !== JSON.stringify(compactLaptopWeek(baseLaptop)))) {
        next.laptop_hours = laptop;
      }
    } else if (mine.laptop_hours !== undefined) {
      next.laptop_hours = mine.laptop_hours;
    }

    await submit(next);
  };

  const removeMine = async () => {
    if (!mine) return;
    const next: FactInput = { ...mine };
    delete next.opening_hours;
    if (!coliving) delete next.laptop_hours;
    await submit(next);
    setGrid(null);
  };

  return (
    <Screen>
      <Head>
        <title>{`${h.editTitle} · ${place.name} · Cosurfing`}</title>
      </Head>
      <TopBar title={h.editTitle} onBack={back} />
      <View style={styles.intro}>
        <CategoryBadge category={place.category} />
        <Text variant="title">{place.name}</Text>
        <Text tone="muted">{h.editIntro}</Text>
      </View>

      <View style={styles.card}>
        <Text variant="bodyStrong">{coliving ? h.title : h.grid.editTitle}</Text>
        {place.hours_source === 'team' ? <Notice tone="info" body={h.editTeamChecked} /> : null}
        {place.hours_source === 'venue' ? <Notice tone="info" body={h.editVenueChecked} /> : null}
        {grid ? <HoursGridEditor value={grid} onChange={change} category={place.category} openOnly={coliving} /> : null}
        {ownHours || (ownLaptop && !coliving) ? (
          <Button title={he.reviewRemove} icon="x" variant="ghost" size="sm" disabled={busy} onPress={removeMine} style={styles.selfStart} />
        ) : null}
      </View>

      {myFactsQuery.error ? <Notice tone="danger" body={myFactsQuery.error.message} /> : null}
      {error ? <Notice tone="danger" body={error} /> : null}
      {saved ? <Notice tone="success" body={isAdmin || isLocalGuide ? h.editSaved : h.editSavedPending} /> : null}
      <Button
        title={busy ? h.editSaving : h.editSave}
        icon="check"
        fullWidth
        loading={busy}
        disabled={busy || !mine}
        onPress={save}
      />
      <Button title={strings.review.backToPlace} variant="ghost" onPress={() => router.replace(placeHref(slug, from))} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {
    gap: spacing.xs,
    alignItems: 'flex-start',
  },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.bgSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
