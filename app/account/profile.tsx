import Head from 'expo-router/head';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RequireAuth } from '@/components/RequireAuth';
import { UserAvatar } from '@/components/UserBadge';
import { Button, Card, Chip, Input, Notice, Screen, Text, TopBar } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { deleteAvatar, pickImage, uploadAvatar } from '@/lib/photoUpload';
import { updateProfile } from '@/lib/queries';
import { cleanProfileLinks, PROFILE_LINK_KEYS, profileLinkUrl, RELATIONSHIP_STATUSES } from '@/lib/social';
import { strings } from '@/lib/strings';
import { spacing } from '@/lib/theme';
import type { ProfileLinks, RelationshipStatus } from '@/lib/types';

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

    </Screen>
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
});
