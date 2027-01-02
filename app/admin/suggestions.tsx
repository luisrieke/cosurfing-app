import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { AdminList, AdminRow, AdminShell } from '@/components/admin/AdminShell';
import { SuggestionCityPicker } from '@/components/admin/SuggestionCityPicker';
import { Badge, Button, CategoryBadge, Chip, Input, Notice, Skeleton, Text } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { formatDate, slugify } from '@/lib/format';
import type { WeeklyHours } from '@/lib/hours';
import { formatWeekSummary } from '@/lib/hoursText';
import { adminApproveSuggestion, adminGetSuggestions, adminSetSuggestionStatus } from '@/lib/queries';
import { menuUrl, signedPhotoUrls } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { PlaceSuggestion } from '@/lib/types';

type Filter = 'pending' | 'approved' | 'rejected' | 'all';

export default function AdminSuggestions() {
  const router = useRouter();
  const { isAdmin } = useAuth();
  const suggestions = useQuery('admin-suggestions', adminGetSuggestions, isAdmin);
  const [filter, setFilter] = useState<Filter>('pending');
  const [openId, setOpenId] = useState<string | null>(null);
  const [slug, setSlug] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = (suggestions.data ?? []).filter((s) => filter === 'all' || s.status === filter);
  const photoPaths = rows.filter((s) => s.status === 'pending').flatMap((s) => s.photos.map((p) => p.path));
  const photoUrls = useQuery(`admin-suggestion-photos:${photoPaths.join(',')}`, () => signedPhotoUrls(photoPaths), photoPaths.length > 0);

  const startApprove = (s: (typeof rows)[number]) => {
    setOpenId(s.id);
    setSlug(slugify(s.name));
    const point = suggestionPoint(s);
    setLat(point ? String(point.lat) : '');
    setLng(point ? String(point.lng) : '');
    setError(null);
  };

  const approve = async (id: string) => {
    const la = Number(lat.replace(',', '.'));
    const ln = Number(lng.replace(',', '.'));
    if (!slugify(slug)) return setError('Slug is required.');
    if (!lat.trim() || !lng.trim() || !Number.isFinite(la) || !Number.isFinite(ln)) return setError(strings.admin.suggestionNeedsPin);
    setBusy(id);
    try {
      const placeId = await adminApproveSuggestion(id, slugify(slug), la, ln);
      setOpenId(null);
      await suggestions.refetch();
      router.push(`/admin/places/${placeId}`);
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      setError(message.includes('suggestion_needs_pin') ? strings.admin.suggestionNeedsPin : message || strings.common.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  const setStatus = async (id: string, status: 'rejected' | 'pending') => {
    setBusy(id);
    try {
      await adminSetSuggestionStatus(id, status);
      await suggestions.refetch();
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminShell title={strings.admin.suggestions}>
      <Head>
        <title>Suggestions · Admin · Cosurfing</title>
      </Head>
      <View style={styles.chips}>
        {(['pending', 'approved', 'rejected', 'all'] as Filter[]).map((f) => (
          <Chip key={f} label={f} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>
      {error ? <Notice tone="danger" body={error} /> : null}
      {suggestions.loading && !suggestions.data ? (
        <Skeleton height={80} />
      ) : suggestions.error ? (
        <Notice tone="danger" body={suggestions.error.message} />
      ) : rows.length === 0 ? (
        <Text tone="muted">{strings.admin.noItems}</Text>
      ) : (
        <AdminList>
          {rows.map((s) => (
            <View key={s.id}>
              <AdminRow
                title={s.name}
                subtitle={[s.city?.name ?? s.city_text ?? '—', s.address, s.website].filter(Boolean).join(' · ')}
                meta={
                  <>
                    <CategoryBadge category={s.category} />
                    <Badge label={s.status} tone={s.status === 'pending' ? 'accent' : s.status === 'approved' ? 'success' : 'neutral'} />
                    <Text variant="caption" tone="faint">
                      {formatDate(s.created_at)}
                    </Text>
                  </>
                }
                right={
                  <View style={styles.rowActions}>
                    {s.place ? (
                      <Button title={strings.suggest.viewPlace} size="sm" variant="secondary" onPress={() => router.push(`/place/${s.place!.slug}`)} />
                    ) : null}
                    {s.status === 'pending' ? (
                      <>
                        <Button title={strings.admin.approve} size="sm" variant="secondary" onPress={() => startApprove(s)} disabled={!s.city} />
                        <Button title={strings.admin.reject} size="sm" variant="ghost" loading={busy === s.id} onPress={() => setStatus(s.id, 'rejected')} />
                      </>
                    ) : s.status === 'rejected' ? (
                      <Button title={strings.admin.reopen} size="sm" variant="ghost" loading={busy === s.id} onPress={() => setStatus(s.id, 'pending')} />
                    ) : null}
                  </View>
                }
              />
              <SuggestionFindings s={s} photoUrls={photoUrls.data} />
              {s.notes ? (
                <View style={styles.notes}>
                  <Text variant="small" tone="muted">
                    “{s.notes}”
                  </Text>
                </View>
              ) : null}
              {!s.city && s.status === 'pending' ? (
                <View style={styles.notes}>
                  <SuggestionCityPicker suggestionId={s.id} cityText={s.city_text} onAssigned={() => suggestions.refetch()} />
                </View>
              ) : null}
              {openId === s.id ? (
                <View style={styles.approveBox}>
                  <Text variant="smallStrong">{strings.admin.approve}</Text>
                  <Input label={strings.admin.fields.slug} value={slug} onChangeText={setSlug} autoCapitalize="none" />
                  <View style={styles.twoCol}>
                    <View style={styles.col}>
                      <Input label={strings.admin.fields.lat} value={lat} onChangeText={setLat} keyboardType="decimal-pad" />
                    </View>
                    <View style={styles.col}>
                      <Input label={strings.admin.fields.lng} value={lng} onChangeText={setLng} keyboardType="decimal-pad" />
                    </View>
                  </View>
                  <Text variant="caption" tone="muted">
                    {suggestionPoint(s)
                      ? 'Coordinates come from the suggester’s GPS or the OpenStreetMap match. Adjust them in the place editor after approving.'
                      : 'No coordinates yet. Look the place up on a map and enter its latitude and longitude.'}
                  </Text>
                  <View style={styles.rowActions}>
                    <Button title={strings.admin.approve} size="sm" loading={busy === s.id} onPress={() => approve(s.id)} />
                    <Button title={strings.common.cancel} size="sm" variant="ghost" onPress={() => setOpenId(null)} />
                  </View>
                </View>
              ) : null}
            </View>
          ))}
        </AdminList>
      )}
    </AdminShell>
  );
}

/** Where the place is: the suggester's GPS fix, else the OpenStreetMap match found by research-places. */
function suggestionPoint(s: PlaceSuggestion): { lat: number; lng: number } | null {
  if (s.lat !== null && s.lng !== null) return { lat: s.lat, lng: s.lng };
  if (s.research?.lat !== undefined && s.research.lng !== undefined) return { lat: s.research.lat, lng: s.research.lng };
  return null;
}

function SuggestionFindings({ s, photoUrls }: { s: PlaceSuggestion; photoUrls: Map<string, string> | undefined }) {
  const r = s.research;
  const lines: string[] = [];
  if (s.lat !== null && s.lng !== null) {
    lines.push(`GPS ${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}${s.location_accuracy_m !== null ? ` (±${Math.round(s.location_accuracy_m)} m)` : ''}`);
  }
  for (const [key, value] of Object.entries(s.details ?? {})) {
    if (value === undefined || value === null) continue;
    const shown =
      key === 'hours' ? formatWeekSummary(value as WeeklyHours) : key === 'day_pass_price_cents' ? `€${((value as number) / 100).toFixed(2)}` : String(value);
    lines.push(`Entered ${key.replace(/_/g, ' ')}: ${shown}`);
  }
  if (s.research_status === 'pending' || s.research_status === 'running') lines.push('Research running…');
  if (r?.matched) {
    lines.push(`OSM match: ${r.osm_name} (${r.osm_type}/${r.osm_id}${r.distance_m != null ? `, ${r.distance_m} m away` : ''})`);
  } else if (s.research_status === 'done' || s.research_status === 'no_match') {
    lines.push(r?.point_source === 'address' ? 'No OpenStreetMap match; position taken from the address' : 'No OpenStreetMap match');
  }
  if (r?.address) lines.push(`Address: ${r.address}${r.address_source === 'reverse' ? ' (nearest address, unconfirmed)' : ''}`);
  if (r?.website) lines.push(`Website: ${r.website}`);
  if (r?.opening_hours) lines.push(`Hours: ${r.opening_hours}`);
  if (r?.phone) lines.push(`Phone: ${r.phone}`);
  if (s.research_status === 'failed' && r?.error) lines.push(`Research failed: ${r.error}`);
  const point = suggestionPoint(s);
  const photos = s.status === 'pending' ? s.photos : [];
  const menus = s.status === 'pending' ? (s.menus ?? []) : [];
  if (lines.length === 0 && photos.length === 0 && menus.length === 0) return null;
  return (
    <View style={styles.notes}>
      {lines.map((line) => (
        <Text key={line} variant="caption" tone="muted">
          {line}
        </Text>
      ))}
      {point ? (
        <Button
          title="Open map"
          icon="map"
          size="sm"
          variant="ghost"
          onPress={() => Linking.openURL(`https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=19/${point.lat}/${point.lng}`)}
          style={styles.selfStart}
        />
      ) : null}
      {photos.length > 0 ? (
        <View style={styles.thumbs}>
          {photos.map((p) => {
            const url = photoUrls?.get(p.path);
            return (
              <View key={p.path} style={styles.thumb}>
                {url ? <Image source={{ uri: url }} style={styles.thumbImage} contentFit="cover" /> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      {menus.length > 0 ? (
        <View style={styles.thumbs}>
          {menus.map((p) => (
            <View key={p.path} style={styles.thumb}>
              <Image source={{ uri: menuUrl(p.path) }} style={styles.thumbImage} contentFit="cover" />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  rowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    alignItems: 'center',
  },
  notes: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    marginTop: -spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  approveBox: {
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.bgSubtle,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    borderRadius: radius.sm,
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  col: {
    flex: 1,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
  thumbs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  thumb: {
    width: 72,
    height: 72,
    borderRadius: radius.sm,
    overflow: 'hidden',
    backgroundColor: colors.bgMuted,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
});
