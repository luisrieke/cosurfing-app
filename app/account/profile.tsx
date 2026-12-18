import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { DestinationSearch } from '@/components/profile/DestinationSearch';
import { RequireAuth } from '@/components/RequireAuth';
import { UserAvatar } from '@/components/UserBadge';
import { Button, Card, Chip, DateInput, Icon, Input, Notice, Screen, Section, Skeleton, Text, TopBar } from '@/components/ui';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { deleteAvatar, pickImage, uploadAvatar } from '@/lib/photoUpload';
import { deleteTrip, getProfileTrips, saveTrip, updateProfile } from '@/lib/queries';
import {
  cleanProfileLinks,
  flagEmoji,
  formatTripDates,
  parseTripDate,
  PROFILE_LINK_KEYS,
  profileLinkUrl,
  RELATIONSHIP_STATUSES,
  todayIso,
  tripPlace,
} from '@/lib/social';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CitySearchResult, ProfileLinks, ProfileTrip, RelationshipStatus } from '@/lib/types';

const BIO_MAX = 300;

export default function EditProfileRoute() {
  return (
    <RequireAuth title={strings.editProfile.title} message={strings.auth.title} redirect="/account/profile">
      <EditProfileScreen />
    </RequireAuth>
  );
}

function EditProfileScreen() {
  const router = useRouter();
  const { user, profile, refresh } = useAuth();
  const e = strings.editProfile;

  const [name, setName] = useState(profile?.display_name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [relationship, setRelationship] = useState<RelationshipStatus | null>(profile?.relationship_status ?? null);
  const [links, setLinks] = useState<ProfileLinks>(profile?.links ?? {});
  const [synced, setSynced] = useState(profile?.id ?? null);
  const [avatarPath, setAvatarPath] = useState<string | null>(profile?.avatar_path ?? null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fill the form once the profile has loaded, without an effect.
  if (profile && profile.id !== synced) {
    setSynced(profile.id);
    setName(profile.display_name ?? '');
    setBio(profile.bio ?? '');
    setRelationship(profile.relationship_status ?? null);
    setLinks(profile.links ?? {});
    setAvatarPath(profile.avatar_path ?? null);
  }

  const linkErrors = Object.fromEntries(
    PROFILE_LINK_KEYS.map((k) => [k, links[k]?.trim() && !profileLinkUrl(k, links[k]) ? e.invalidLink(strings.profileLinks[k]) : null]),
  ) as Record<string, string | null>;
  const hasLinkError = Object.values(linkErrors).some(Boolean);

  const changeAvatar = async (remove = false) => {
    if (!user) return;
    setError(null);
    try {
      const uri = remove ? null : await pickImage(() => setAvatarBusy(true));
      if (!remove && !uri) return;
      setAvatarBusy(true);
      const previous = avatarPath;
      const next = uri ? await uploadAvatar(user.id, uri) : null;
      await updateProfile(user.id, { avatar_path: next });
      setAvatarPath(next);
      void refresh();
      if (previous) void deleteAvatar(previous).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
    } finally {
      setAvatarBusy(false);
    }
  };

  const save = async () => {
    if (!user || hasLinkError) return;
    setSaving(true);
    setError(null);
    try {
      await updateProfile(user.id, {
        display_name: name.trim() || null,
        bio: bio.trim() || null,
        relationship_status: relationship,
        links: cleanProfileLinks(links),
      });
      await refresh();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : strings.common.somethingWentWrong);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Head>
        <title>{`${e.title} · Cosurfing`}</title>
      </Head>
      <TopBar title={e.title} onBack={() => (router.canGoBack() ? router.back() : router.replace('/account'))} />

      <Card style={styles.card}>
        <View style={styles.avatarRow}>
          <UserAvatar name={name || 'C'} path={avatarPath} size={72} />
          <View style={styles.avatarActions}>
            <Button title={e.changePhoto} icon="camera" variant="secondary" size="sm" loading={avatarBusy} onPress={() => void changeAvatar()} />
            {avatarPath ? <Button title={e.removePhoto} variant="ghost" size="sm" onPress={() => void changeAvatar(true)} /> : null}
          </View>
        </View>

        <Input label={e.name} value={name} onChangeText={setName} maxLength={60} autoCapitalize="words" />

        <Input
          label={e.bio}
          hint={`${e.bioHint} ${e.bioCount(bio.length)}`}
          value={bio}
          onChangeText={(t) => setBio(t.slice(0, BIO_MAX))}
          multiline
          numberOfLines={4}
          maxLength={BIO_MAX}
          style={styles.bio}
        />

        <View style={styles.field}>
          <Text variant="smallStrong">{e.relationship}</Text>
          <Text variant="small" tone="muted">
            {e.relationshipHint}
          </Text>
          <View style={styles.chips}>
            <Chip label={e.relationshipNone} selected={relationship === null} onPress={() => setRelationship(null)} />
            {RELATIONSHIP_STATUSES.map((s) => (
              <Chip key={s} label={strings.relationship[s]} selected={relationship === s} onPress={() => setRelationship(s)} />
            ))}
          </View>
        </View>

        <View style={styles.field}>
          <Text variant="smallStrong">{e.links}</Text>
          <Text variant="small" tone="muted">
            {e.linksHint}
          </Text>
          {PROFILE_LINK_KEYS.map((k) => (
            <Input
              key={k}
              label={strings.profileLinks[k]}
              value={links[k] ?? ''}
              onChangeText={(t) => setLinks((l) => ({ ...l, [k]: t }))}
              placeholder={e.placeholders[k]}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={k === 'website' ? 'url' : 'default'}
              maxLength={200}
              error={linkErrors[k]}
            />
          ))}
        </View>

        {error ? <Notice tone="danger" body={error} /> : null}
        <View style={styles.saveRow}>
          <Button title={saved ? e.saved : e.save} icon={saved ? 'check' : undefined} loading={saving} disabled={hasLinkError} onPress={() => void save()} />
          {user ? <Button title={e.viewProfile} variant="ghost" onPress={() => router.push(`/u/${user.id}`)} /> : null}
        </View>
      </Card>

      {user ? <TripsEditor userId={user.id} /> : null}
    </Screen>
  );
}

// ---------------------------------------------------------------------------
// Travels
// ---------------------------------------------------------------------------

interface TripDraft {
  id?: string;
  destination: CitySearchResult | null;
  from: string;
  to: string;
  note: string;
}

const emptyDraft: TripDraft = { destination: null, from: '', to: '', note: '' };

const datePlaceholder = Platform.OS === 'web' ? strings.editProfile.pickDate : strings.editProfile.datePlaceholder;

/** The last start day the database accepts (three years ahead). */
function latestTripStart(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1095);
  return todayIso(d);
}

function draftFromTrip(t: ProfileTrip): TripDraft {
  return {
    id: t.id,
    destination: {
      name: t.name,
      countryCode: t.country_code ?? '',
      countryName: t.country_name ?? '',
      lat: t.lat ?? 0,
      lng: t.lng ?? 0,
      region: t.region ?? undefined,
    },
    from: t.starts_on,
    to: t.ends_on ?? '',
    note: t.note ?? '',
  };
}

function TripsEditor({ userId }: { userId: string }) {
  const e = strings.editProfile;
  const trips = useQuery(`profile-trips:${userId}:${userId}`, () => getProfileTrips(userId), true);
  const [draft, setDraft] = useState<TripDraft | null>(null);
  const [errors, setErrors] = useState<{ destination?: string; from?: string; to?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const submit = async () => {
    if (!draft) return;
    const next: typeof errors = {};
    const startsOn = parseTripDate(draft.from, 'start');
    const endsOn = draft.to.trim() ? parseTripDate(draft.to, 'end') : null;
    if (!draft.destination) next.destination = e.pickDestination;
    if (!startsOn) next.from = e.invalidStart;
    if (draft.to.trim() && !endsOn) next.to = e.invalidEnd;
    if (startsOn && endsOn && endsOn < startsOn) next.to = e.endBeforeStart;
    setErrors(next);
    if (Object.keys(next).length > 0 || !draft.destination || !startsOn) return;
    setBusy(true);
    try {
      const d = draft.destination;
      await saveTrip(
        userId,
        {
          name: d.name,
          region: d.region ?? null,
          country_code: d.countryCode || null,
          country_name: d.countryName || null,
          lat: d.lat || d.lng ? d.lat : null,
          lng: d.lat || d.lng ? d.lng : null,
          starts_on: startsOn,
          ends_on: endsOn,
          note: draft.note.trim() || null,
        },
        draft.id,
      );
      setDraft(null);
      await trips.refetch();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setErrors({ form: message.includes('three years') ? e.tooFarAhead : message || strings.common.somethingWentWrong });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setDeleting(id);
    try {
      await deleteTrip(id);
      await trips.refetch();
    } finally {
      setDeleting(null);
    }
  };

  const ordered = [...(trips.data ?? [])].sort(
    (a, b) => a.starts_on.localeCompare(b.starts_on) || (a.ends_on ?? '9999').localeCompare(b.ends_on ?? '9999'),
  );

  return (
    <Section title={e.trips}>
      <Text tone="muted">{e.tripsHint}</Text>
      {draft ? (
        <Card style={styles.card}>
          <DestinationSearch value={draft.destination} onPick={(d) => setDraft({ ...draft, destination: d })} error={errors.destination} />
          <View style={styles.dates}>
            <View style={styles.flex}>
              <DateInput
                label={e.from}
                value={draft.from}
                onChange={(t) => setDraft({ ...draft, from: t })}
                placeholder={datePlaceholder}
                max={latestTripStart()}
                error={errors.from}
              />
            </View>
            <View style={styles.flex}>
              <DateInput
                label={e.toOptional}
                value={draft.to}
                onChange={(t) => setDraft({ ...draft, to: t })}
                placeholder={datePlaceholder}
                min={parseTripDate(draft.from, 'start') ?? undefined}
                clearable
                error={errors.to}
              />
            </View>
          </View>
          <Input
            label={e.note}
            optional
            value={draft.note}
            onChangeText={(t) => setDraft({ ...draft, note: t })}
            placeholder={e.notePlaceholder}
            maxLength={280}
          />
          {errors.form ? <Notice tone="danger" body={errors.form} /> : null}
          <View style={styles.saveRow}>
            <Button title={e.saveTrip} loading={busy} onPress={() => void submit()} />
            <Button
              title={e.cancel}
              variant="ghost"
              onPress={() => {
                setDraft(null);
                setErrors({});
              }}
            />
          </View>
        </Card>
      ) : (
        <Button title={e.addTrip} icon="plus" variant="secondary" onPress={() => setDraft({ ...emptyDraft })} style={styles.selfStart} />
      )}

      {trips.loading && !trips.data ? (
        <Skeleton height={80} />
      ) : ordered.length === 0 ? (
        <Text tone="muted">{e.noTrips}</Text>
      ) : (
        <View style={styles.trips}>
          {ordered.map((t) => (
            <View key={t.id} style={styles.trip}>
              <Text style={styles.flag}>{flagEmoji(t.country_code) || '📍'}</Text>
              <View style={styles.flex}>
                <Text variant="bodyStrong" numberOfLines={1}>
                  {tripPlace(t)}
                </Text>
                <Text variant="small" tone="muted">
                  {formatTripDates(t.starts_on, t.ends_on)}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setErrors({});
                  setDraft(draftFromTrip(t));
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${e.editTrip} ${t.name}`}
                style={styles.iconBtn}
              >
                <Icon name="edit-2" size={16} color={colors.textMuted} />
              </Pressable>
              <Pressable
                onPress={() => void remove(t.id)}
                disabled={deleting === t.id}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`${e.deleteTrip} ${t.name}`}
                style={styles.iconBtn}
              >
                <Icon name="trash-2" size={16} color={deleting === t.id ? colors.textFaint : colors.danger} />
              </Pressable>
            </View>
          ))}
        </View>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.lg,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  avatarActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  bio: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  field: {
    gap: spacing.sm,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  saveRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  dates: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  trips: {
    gap: spacing.xs,
  },
  trip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  flag: {
    fontSize: 22,
    lineHeight: 28,
  },
  iconBtn: {
    padding: spacing.xs,
  },
  selfStart: {
    alignSelf: 'flex-start',
  },
});
