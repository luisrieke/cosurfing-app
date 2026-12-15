import Head from 'expo-router/head';
import { useMemo, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';

import { AdminList, AdminRow, AdminShell } from '@/components/admin/AdminShell';
import { RetreatReviewQueue } from '@/components/admin/RetreatReviewQueue';
import { Badge, Button, Card, Chip, Input, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { adminDeleteRetreat, adminEnsureOrganizer, adminFindRetreatPlace, adminGetRetreats, adminSaveRetreat, adminSetRetreatsOnly } from '@/lib/queries';
import { formatRetreatDates, localIsoDate, parseLatLng, retreatInputError, retreatPhase, type Retreat, type RetreatInput } from '@/lib/retreats';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';

interface Draft {
  name: string;
  organizer: string;
  location_name: string;
  coordinates: string;
  starts_on: string;
  ends_on: string;
  url: string;
  source_url: string;
  price_note: string;
  description: string;
  published: boolean;
  place: string;
  retreats_only: boolean;
}

const EMPTY: Draft = {
  name: '',
  organizer: '',
  location_name: '',
  coordinates: '',
  starts_on: '',
  ends_on: '',
  url: '',
  source_url: '',
  price_note: '',
  description: '',
  published: true,
  place: '',
  retreats_only: false,
};

function toDraft(r: Retreat): Draft {
  return {
    name: r.name,
    organizer: r.organizer_ref?.name ?? r.organizer ?? '',
    location_name: r.location_name,
    coordinates: `${r.lat}, ${r.lng}`,
    starts_on: r.starts_on,
    ends_on: r.ends_on,
    url: r.url ?? '',
    source_url: r.source_url ?? '',
    price_note: r.price_note ?? '',
    description: r.description ?? '',
    published: r.published,
    place: r.place?.slug ?? '',
    retreats_only: r.place?.retreats_only ?? false,
  };
}

/** "coliving-parga" or a link like https://cosurfing.app/place/coliving-parga?from=map. */
function placeSlug(value: string): string {
  const v = value.trim();
  const m = /\/place\/([^/?#]+)/.exec(v);
  return (m ? m[1]! : v).toLowerCase();
}

const orNull = (v: string) => (v.trim() ? v.trim() : null);

function confirm(message: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(message)) onYes();
    return;
  }
  Alert.alert(message, undefined, [
    { text: strings.common.cancel, style: 'cancel' },
    { text: strings.retreats.admin.delete, style: 'destructive', onPress: onYes },
  ]);
}

export default function AdminRetreats() {
  const { isAdmin, user } = useAuth();
  const a = strings.retreats.admin;
  const list = useQuery(`admin-retreats:${user?.id}`, adminGetRetreats, isAdmin);
  // null: no form open; 'new': adding; otherwise the id being edited.
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = localIsoDate(new Date());

  const rows = useMemo(() => list.data ?? [], [list.data]);
  const activeCount = rows.filter((r) => r.published && retreatPhase(r, today).kind !== 'ended').length;

  const open = (r: Retreat | null) => {
    setError(null);
    setEditing(r ? r.id : 'new');
    setDraft(r ? toDraft(r) : EMPTY);
  };
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    setError(null);
    let place = null;
    if (draft.place.trim()) {
      try {
        place = await adminFindRetreatPlace(placeSlug(draft.place));
      } catch (e) {
        setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
        return;
      }
      if (!place) {
        setError(a.placeNotFound);
        return;
      }
    }
    const coords = draft.coordinates.trim() ? parseLatLng(draft.coordinates) : place ? { lat: place.lat, lng: place.lng } : null;
    if (!coords) {
      setError(a.badCoordinates);
      return;
    }
    const organizer = orNull(draft.organizer);
    const input: RetreatInput = {
      place_id: place?.id ?? null,
      name: draft.name.trim(),
      organizer,
      organizer_id: null,
      description: orNull(draft.description),
      location_name: draft.location_name.trim(),
      lat: coords.lat,
      lng: coords.lng,
      starts_on: draft.starts_on.trim(),
      ends_on: draft.ends_on.trim(),
      url: orNull(draft.url),
      source_url: orNull(draft.source_url),
      price_note: orNull(draft.price_note),
      published: draft.published,
    };
    const invalid = retreatInputError(input);
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (organizer) input.organizer_id = await adminEnsureOrganizer(organizer);
      await adminSaveRetreat(editing === 'new' ? null : editing, input);
      if (place && place.retreats_only !== draft.retreats_only) await adminSetRetreatsOnly(place.id, draft.retreats_only);
      setEditing(null);
      await list.refetch(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setSaving(false);
    }
  };

  const remove = (id: string) =>
    confirm(a.deleteConfirm, async () => {
      try {
        await adminDeleteRetreat(id);
        setEditing(null);
        await list.refetch(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
      }
    });

  return (
    <AdminShell title={a.title}>
      <Head>
        <title>Retreats · Admin · Cosurfing</title>
      </Head>
      <Text tone="muted">{a.hint}</Text>
      {editing ? (
        <Card style={styles.form}>
          <Text variant="bodyStrong">{editing === 'new' ? a.add : a.edit}</Text>
          <Input label={a.name} value={draft.name} onChangeText={(v) => set('name', v)} />
          <Input label={a.organizer} optional hint={a.organizerHint} value={draft.organizer} onChangeText={(v) => set('organizer', v)} />
          <Input
            label={a.place}
            optional
            hint={a.placeHint}
            value={draft.place}
            onChangeText={(v) => set('place', v)}
            autoCapitalize="none"
          />
          {draft.place.trim() ? (
            <View style={styles.actions}>
              <Chip label={a.retreatsOnly} icon="calendar" selected={draft.retreats_only} onPress={() => set('retreats_only', !draft.retreats_only)} />
            </View>
          ) : null}
          <Input label={a.location} hint={a.locationHint} value={draft.location_name} onChangeText={(v) => set('location_name', v)} />
          <Input
            label={a.coordinates}
            hint={a.coordinatesHint}
            value={draft.coordinates}
            onChangeText={(v) => set('coordinates', v)}
            autoCapitalize="none"
          />
          <View style={styles.dates}>
            <View style={styles.flex}>
              <Input label={a.startsOn} placeholder="2027-01-12" value={draft.starts_on} onChangeText={(v) => set('starts_on', v)} autoCapitalize="none" />
            </View>
            <View style={styles.flex}>
              <Input label={a.endsOn} placeholder="2027-01-19" value={draft.ends_on} onChangeText={(v) => set('ends_on', v)} autoCapitalize="none" />
            </View>
          </View>
          <Input label={a.url} optional value={draft.url} onChangeText={(v) => set('url', v)} autoCapitalize="none" keyboardType="url" />
          <Input label={a.sourceUrl} optional value={draft.source_url} onChangeText={(v) => set('source_url', v)} autoCapitalize="none" keyboardType="url" />
          <Input label={a.price} optional placeholder="from €890" value={draft.price_note} onChangeText={(v) => set('price_note', v)} />
          <Input label={a.description} optional multiline value={draft.description} onChangeText={(v) => set('description', v)} />
          <View style={styles.actions}>
            <Chip label={a.published} icon="eye" selected={draft.published} onPress={() => set('published', !draft.published)} />
          </View>
          {error ? <Notice tone="danger" body={error} /> : null}
          <View style={styles.actions}>
            <Button title={a.save} icon="check" loading={saving} onPress={() => void save()} />
            <Button title={a.cancel} variant="secondary" onPress={() => setEditing(null)} />
            {editing !== 'new' ? <Button title={a.delete} variant="danger" icon="trash-2" onPress={() => remove(editing)} /> : null}
          </View>
        </Card>
      ) : (
        <View style={styles.actions}>
          <Button title={a.add} icon="plus" onPress={() => open(null)} />
          {list.data ? <Badge label={a.active(activeCount)} tone="retreat" icon="calendar" /> : null}
        </View>
      )}
      {!editing && error ? <Notice tone="danger" body={error} /> : null}
      {list.error ? <Notice tone="danger" body={list.error.message} /> : null}
      {list.loading && !list.data ? (
        <Skeleton height={96} />
      ) : rows.length === 0 ? (
        <Text tone="muted">{a.empty}</Text>
      ) : (
        <AdminList>
          {rows.map((r) => {
            const ended = retreatPhase(r, today).kind === 'ended';
            return (
              <AdminRow
                key={r.id}
                icon="calendar"
                title={r.name}
                subtitle={[formatRetreatDates(r.starts_on, r.ends_on), r.place?.name ?? r.location_name, r.organizer_ref?.name ?? r.organizer].filter(Boolean).join(' · ')}
                meta={
                  <Badge
                    label={!r.published ? a.hidden : ended ? a.past : a.current}
                    tone={!r.published ? 'neutral' : ended ? 'neutral' : 'retreat'}
                  />
                }
                onPress={() => open(r)}
              />
            );
          })}
        </AdminList>
      )}
      <RetreatReviewQueue />
    </AdminShell>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.md,
  },
  dates: {
    flexDirection: 'row',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  flex: {
    flex: 1,
    minWidth: 160,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
