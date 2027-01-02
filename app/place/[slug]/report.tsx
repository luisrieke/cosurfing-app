import Head from 'expo-router/head';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { PinPickerMap } from '@/components/place/PinPickerMap';
import { RequireAuth } from '@/components/RequireAuth';
import { Button, Chip, EmptyState, Icon, Input, Notice, Screen, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { placeHref, withFrom } from '@/lib/mapReturn';
import { isReportKind, NO_WORK_REASON_ORDER, NO_WORK_REASONS, REPORT_KIND_ORDER, REPORT_KINDS } from '@/lib/placeReports';
import { createReport, getPlaceBySlug, getPlaceContacts } from '@/lib/queries';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { LatLng, NoWorkReason, PlaceReportKind } from '@/lib/types';

export default function ReportRoute() {
  const { slug, kind, from } = useLocalSearchParams<{ slug: string; kind?: string; from?: string }>();
  const redirect = withFrom(isReportKind(kind) ? `/place/${slug}/report?kind=${kind}` : `/place/${slug}/report`, from);
  return (
    <RequireAuth
      title={kind === 'no_work' ? strings.report.noWorkTitle : kind === 'closed' ? strings.report.closedTitle : strings.report.title}
      message={
        kind === 'no_work'
          ? strings.place.signInToReportNoWork
          : kind === 'closed'
            ? strings.place.signInToReportClosed
            : strings.place.signInToReport
      }
      redirect={redirect}
    >
      <ReportScreen slug={slug!} initialKind={isReportKind(kind) ? kind : 'other'} />
    </RequireAuth>
  );
}

function ReportScreen({ slug, initialKind }: { slug: string; initialKind: PlaceReportKind }) {
  const router = useRouter();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { user, isAdmin, isLocalGuide } = useAuth();
  const placeQuery = useQuery(`place:${slug}`, () => getPlaceBySlug(slug));
  const place = placeQuery.data ?? null;
  const contactsQuery = useQuery(`contacts:${place?.id}:${user?.id ?? ''}`, () => getPlaceContacts(place!.id), Boolean(place && user));
  const [kind, setKind] = useState<PlaceReportKind>(initialKind);
  const [reason, setReason] = useState<NoWorkReason | null>(null);
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [pin, setPin] = useState<LatLng | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const noWork = kind === 'no_work';
  const closed = kind === 'closed';
  const location = kind === 'location';
  const pinMoved = location && pin !== null && place !== null && (pin.lat !== place.lat || pin.lng !== place.lng);
  const nameKind = kind === 'name';
  const typedName = (newName ?? place?.name ?? '').trim();
  const nameChanged = nameKind && place !== null && typedName.length >= 2 && typedName !== place.name.trim();
  const quick = noWork || closed;
  const title = noWork ? strings.report.noWorkTitle : closed ? strings.report.closedTitle : strings.report.title;
  const back = () => (router.canGoBack() ? router.back() : router.replace(placeHref(slug, from)));

  const submit = async () => {
    if (!user || !place) return;
    if (noWork && !reason) {
      setError(strings.report.noWorkWhy);
      return;
    }
    if (nameKind && typedName.length < 2) {
      setNameError(strings.report.nameTooShort);
      return;
    }
    const fallback =
      noWork && reason
        ? NO_WORK_REASONS[reason].body
        : closed
          ? strings.report.closedBody
          : pinMoved
            ? strings.report.pinMovedBody
            : nameChanged
              ? strings.report.nameChangedBody(typedName)
              : null;
    const text = fallback && body.trim().length < 5 ? fallback : body;
    if (text.trim().length < 5) {
      setError(location ? strings.report.pinMoveOrDescribe : nameKind ? strings.report.nameChangeOrDescribe : strings.report.minBody);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createReport(user.id, place.id, text, kind, noWork ? reason : null, pinMoved ? pin : null, nameChanged ? typedName : null);
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(false);
    }
  };

  if (placeQuery.loading) {
    return (
      <Screen>
        <TopBar title={title} onBack={back} />
        <Skeleton height={28} width="60%" />
        <Skeleton height={120} />
      </Screen>
    );
  }
  if (!place) {
    return (
      <Screen>
        <TopBar title={title} onBack={back} />
        <EmptyState icon="map-pin" title={strings.place.notFound} actionLabel={strings.notFound.home} onAction={() => router.replace('/')} />
      </Screen>
    );
  }

  const info = REPORT_KINDS[kind];
  const current = info.current?.(place, contactsQuery.data ?? null) ?? null;

  return (
    <Screen>
      <Head>
        <title>{`${title} · ${place.name} · Cosurfing`}</title>
      </Head>
      <TopBar title={title} onBack={back} />
      <View style={styles.intro}>
        <Text variant="title">{place.name}</Text>
        <Text tone="muted">{noWork ? strings.report.noWorkIntro : closed ? strings.report.closedIntro : strings.report.intro}</Text>
      </View>

      {sent ? (
        <>
          <Notice
            tone="success"
            body={
              noWork
                ? isAdmin || isLocalGuide
                  ? strings.report.noWorkApplied
                  : strings.report.noWorkSent
                : closed
                  ? strings.report.closedSent
                  : pinMoved && (isAdmin || isLocalGuide)
                    ? strings.report.pinApplied
                    : nameChanged && (isAdmin || isLocalGuide)
                      ? strings.report.nameApplied
                      : strings.report.sent
            }
          />
          <Button title={strings.common.back} variant="secondary" onPress={back} />
        </>
      ) : (
        <>
          <View style={styles.block}>
            <Text variant="smallStrong">{strings.report.whatWrong}</Text>
            <View style={styles.kinds}>
              {REPORT_KIND_ORDER.map((k) => (
                <Chip
                  key={k}
                  label={REPORT_KINDS[k].label}
                  icon={REPORT_KINDS[k].icon}
                  selected={kind === k}
                  onPress={() => {
                    setKind(k);
                    setError(null);
                    setNameError(null);
                  }}
                />
              ))}
            </View>
          </View>
          {noWork ? (
            <View style={styles.block}>
              <Text variant="smallStrong">{strings.report.noWorkWhy}</Text>
              {NO_WORK_REASON_ORDER.map((r) => {
                const selected = reason === r;
                return (
                  <Pressable
                    key={r}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => {
                      setReason(r);
                      setError(null);
                    }}
                    style={({ pressed }) => [styles.reason, selected && styles.reasonSelected, pressed && styles.reasonPressed]}
                  >
                    <Icon name={NO_WORK_REASONS[r].icon} size={20} color={selected ? colors.danger : colors.textMuted} />
                    <View style={styles.reasonText}>
                      <Text variant="bodyStrong">{NO_WORK_REASONS[r].label}</Text>
                      <Text variant="small" tone="muted">
                        {NO_WORK_REASONS[r].hint}
                      </Text>
                    </View>
                    <Icon name={selected ? 'check-circle' : 'circle'} size={20} color={selected ? colors.danger : colors.borderStrong} />
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {current ? (
            <Text variant="small" tone="muted">
              {strings.report.currentValue(current)}
            </Text>
          ) : null}
          {location ? (
            <PinPickerMap
              position={pin ?? { lat: place.lat, lng: place.lng }}
              category={place.category}
              excludeId={place.id}
              moved={pinMoved}
              onChange={(next) => {
                setPin(next);
                setError(null);
              }}
              onReset={() => setPin(null)}
              resetLabel={strings.report.pinBackToCurrent}
              idleHint={strings.report.pinIdleHint}
              movedHint={isAdmin || isLocalGuide ? strings.report.pinMovedHintTrusted : strings.report.pinMovedHint}
              height={220}
              editHeight={380}
            />
          ) : null}
          {nameKind ? (
            <Input
              label={strings.report.nameLabel}
              hint={isAdmin || isLocalGuide ? strings.report.nameHintTrusted : strings.report.nameHint}
              value={newName ?? place.name}
              onChangeText={(v) => {
                setNewName(v);
                setNameError(null);
                setError(null);
              }}
              maxLength={120}
              error={nameError}
              autoFocus
              selectTextOnFocus
            />
          ) : null}
          <Input
            value={body}
            onChangeText={setBody}
            placeholder={
              pinMoved ? strings.report.locationOptionalPlaceholder : nameChanged ? strings.report.nameOptionalPlaceholder : info.placeholder
            }
            multiline
            maxLength={1000}
            error={error}
            autoFocus={!quick && !location && !nameKind}
          />
          <Button
            title={noWork ? strings.report.noWorkSubmit : closed ? strings.report.closedSubmit : strings.report.submit}
            size="lg"
            fullWidth
            loading={busy}
            disabled={noWork && !reason}
            onPress={submit}
          />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {
    gap: spacing.xs,
  },
  block: {
    gap: spacing.sm,
  },
  kinds: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  reasonSelected: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerSoft,
  },
  reasonPressed: {
    opacity: 0.85,
  },
  reasonText: {
    flex: 1,
    gap: 2,
  },
});
