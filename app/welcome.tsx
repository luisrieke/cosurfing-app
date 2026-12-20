import { Image } from 'expo-image';
import Head from 'expo-router/head';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FounderFollowCard } from '@/components/follow/FounderFollow';
import { RequireAuth } from '@/components/RequireAuth';
import { SearchField } from '@/components/SearchField';
import { Button, Icon, Input, Notice, Screen, Text } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { useListNavigation } from '@/hooks/useListNavigation';
import { useQuery } from '@/hooks/useQuery';
import { useAuth } from '@/lib/auth';
import { FOUNDER_ID, founderAsked } from '@/lib/founder';
import { deleteAvatar, pickImage, uploadAvatar } from '@/lib/photoUpload';
import { getCitiesByIds, listCities, updateProfile } from '@/lib/queries';
import { avatarUrl } from '@/lib/storage';
import { strings } from '@/lib/strings';
import { colors, radius, spacing } from '@/lib/theme';
import type { CityListItem } from '@/lib/types';

const MAX_CITIES = 3;

type PickedCity = Pick<CityListItem, 'id' | 'name' | 'slug' | 'country_name'>;

export default function WelcomeRoute() {
  return (
    <RequireAuth title={strings.welcome.title} message={strings.funnel.gateBody} redirect="/welcome">
      <WelcomeScreen />
    </RequireAuth>
  );
}

function WelcomeScreen() {
  const router = useRouter();
  const { redirect } = useLocalSearchParams<{ redirect?: string }>();
  const { user, profile, refresh } = useAuth();
  const [step, setStep] = useState<'profile' | 'founder'>('profile');
  const [name, setName] = useState(profile?.display_name ?? '');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<PickedCity[] | null>(null);
  const [avatarPath, setAvatarPath] = useState<string | null>(profile?.avatar_path ?? null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailNudges, setEmailNudges] = useState(profile?.email_nudges ?? false);
  const q = useDebounced(query.trim(), 200);

  const savedIds = profile?.city_ids?.length ? profile.city_ids : profile?.home_city_id ? [profile.home_city_id] : [];
  const savedQuery = useQuery(`profile-cities:${savedIds.join(',')}`, () => getCitiesByIds(savedIds), savedIds.length > 0 && !picked);
  const cities: PickedCity[] = picked ?? (savedQuery.data ?? []).map((c) => ({ id: c.id, name: c.name, slug: c.slug, country_name: c.country_name }));
  const selectedCity = cities[0] ?? null;
  const citiesQuery = useQuery(`welcome-cities:${q}`, () => listCities({ q, continent: null, sort: q ? 'population' : 'score', limit: 6, offset: 0 }), q.length >= 2);
  const results = (citiesQuery.data?.items ?? []).filter((c) => !cities.some((s) => s.id === c.id));
  const addCity = (c: CityListItem) => {
    setPicked([...cities, { id: c.id, name: c.name, slug: c.slug, country_name: c.country_name }]);
    setQuery('');
  };
  const cityNav = useListNavigation({ items: results, getKey: (c) => c.id, onPick: addCity });

  const safeRedirect = redirect && redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : null;
  const askFounder = user?.id !== FOUNDER_ID && !founderAsked(user);

  const saveProfile = async () => {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      await updateProfile(user.id, {
        display_name: name.trim() || null,
        home_city_id: selectedCity?.id ?? null,
        city_ids: cities.map((c) => c.id),
        email_nudges: emailNudges,
      });
      void refresh();
      if (askFounder) setStep('founder');
      else await finish();
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setBusy(false);
    }
  };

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
    } catch (e) {
      setError(e instanceof Error ? e.message : strings.common.somethingWentWrong);
    } finally {
      setAvatarBusy(false);
    }
  };

  const dest = (safeRedirect ?? (selectedCity ? `/${selectedCity.slug}` : '/')) as Href;

  const finish = async () => {
    if (!user) return;
    await updateProfile(user.id, { onboarded_at: new Date().toISOString() }).catch(() => undefined);
    void refresh();
    router.replace(dest);
  };

  return (
    <Screen>
      <Head>
        <title>{`${strings.welcome.title} · Cosurfing`}</title>
      </Head>
      <View style={styles.intro}>
        <Text variant="title">{strings.welcome.title}</Text>
        <Text tone="muted">{strings.welcome.subtitle}</Text>
      </View>
      {error ? <Notice tone="danger" body={error} /> : null}

      {step === 'profile' ? (
        <View style={styles.form}>
          <View style={styles.avatarRow}>
            <Pressable
              onPress={() => void changeAvatar()}
              disabled={avatarBusy}
              style={styles.avatar}
              accessibilityRole="button"
              accessibilityLabel={avatarPath ? strings.welcome.avatarChange : strings.welcome.avatarAdd}
            >
              {avatarPath ? (
                <Image source={{ uri: avatarUrl(avatarPath) }} style={styles.avatarImage} contentFit="cover" />
              ) : (
                <Icon name="camera" size={28} color={colors.accent} />
              )}
            </Pressable>
            <View style={[styles.flex, styles.block]}>
              <Text variant="smallStrong">{strings.welcome.avatarLabel}</Text>
              <Text variant="small" tone="muted">
                {strings.welcome.avatarHint}
              </Text>
              <View style={styles.avatarActions}>
                <Button
                  title={avatarPath ? strings.welcome.avatarChange : strings.welcome.avatarAdd}
                  icon="image"
                  variant="secondary"
                  size="sm"
                  loading={avatarBusy}
                  onPress={() => void changeAvatar()}
                />
                {avatarPath && !avatarBusy ? (
                  <Button title={strings.welcome.avatarRemove} variant="ghost" size="sm" onPress={() => void changeAvatar(true)} />
                ) : null}
              </View>
            </View>
          </View>
          <Input
            label={strings.welcome.nameLabel}
            hint={strings.welcome.nameHint}
            value={name}
            onChangeText={setName}
            autoComplete="given-name"
            maxLength={40}
          />
          <View style={styles.block}>
            <Text variant="smallStrong">{strings.welcome.cityLabel}</Text>
            <Text variant="small" tone="muted">
              {strings.welcome.cityHint(MAX_CITIES)}
            </Text>
            {cities.map((c, i) => (
              <Pressable
                key={c.id}
                onPress={() => setPicked(cities.filter((s) => s.id !== c.id))}
                style={styles.selectedCity}
                accessibilityRole="button"
                accessibilityLabel={strings.welcome.removeCity(c.name)}
              >
                <Icon name="map-pin" size={16} color={colors.accent} />
                <Text variant="bodyStrong" style={styles.flex}>
                  {c.name}, {c.country_name}
                </Text>
                {i === 0 && cities.length > 1 ? (
                  <Text variant="caption" tone="muted">
                    {strings.welcome.homeCity}
                  </Text>
                ) : null}
                <Icon name="x" size={16} color={colors.textMuted} />
              </Pressable>
            ))}
            {cities.length < MAX_CITIES ? (
              <>
                <SearchField
                  value={query}
                  onChangeText={setQuery}
                  placeholder={cities.length ? strings.welcome.cityAddPlaceholder : strings.welcome.cityPlaceholder}
                  onKeyPress={cityNav.onKeyPress}
                  onSubmit={() => {
                    if (!cityNav.pickActive() && results[0]) addCity(results[0]);
                  }}
                />
                {results.map((c, i) => (
                  <Pressable
                    key={c.id}
                    onPress={() => addCity(c)}
                    onHoverIn={() => cityNav.setActive(i)}
                    style={({ pressed }) => [styles.cityOption, (pressed || cityNav.active === i) && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: cityNav.active === i }}
                  >
                    <Text variant="body">{c.name}</Text>
                    <Text variant="small" tone="muted">
                      {c.country_name}
                    </Text>
                  </Pressable>
                ))}
              </>
            ) : null}
          </View>
          <Pressable
            style={styles.check}
            onPress={() => setEmailNudges(!emailNudges)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: emailNudges }}
          >
            <Icon name={emailNudges ? 'check-square' : 'square'} size={20} color={emailNudges ? colors.accent : colors.textMuted} />
            <Text variant="small" style={styles.flex}>
              {strings.welcome.emailNudges}
            </Text>
          </Pressable>
          <Button title={strings.welcome.continue} size="lg" fullWidth loading={busy} onPress={() => void saveProfile()} />
          <Button title={strings.welcome.skip} variant="ghost" onPress={() => (askFounder ? setStep('founder') : void finish())} />
        </View>
      ) : (
        <View style={styles.form}>
          <FounderFollowCard onDone={() => void finish()} />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: {
    gap: spacing.xs,
  },
  form: {
    gap: spacing.lg,
  },
  block: {
    gap: spacing.sm,
  },
  check: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  selectedCity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  cityOption: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  pressed: {
    backgroundColor: colors.bgSubtle,
  },
});
