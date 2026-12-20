import { usePathname, useRouter } from 'expo-router';
import { useState } from 'react';
import type { ViewStyle } from 'react-native';

import { Button } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { signUpHref } from '@/lib/funnel';
import { setFollow } from '@/lib/queries';
import { strings } from '@/lib/strings';

/**
 * One-tap follow / unfollow. Updates optimistically and reports the confirmed state, so lists
 * that show the same member several times (feed cards) can stay in sync. Signed-out visitors
 * are sent to sign up and come back to the same page.
 */
export function FollowButton({
  userId,
  following,
  followsYou = false,
  onChange,
  size = 'sm',
  style,
}: {
  userId: string;
  following: boolean;
  followsYou?: boolean;
  onChange?: (following: boolean, followerCount: number | null) => void;
  size?: 'sm' | 'md';
  style?: ViewStyle;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // The tapped state wins until the parent passes a new value (e.g. another card of the same member).
  const [local, setLocal] = useState<boolean | null>(null);
  const [prevFollowing, setPrevFollowing] = useState(following);
  if (prevFollowing !== following) {
    setPrevFollowing(following);
    setLocal(null);
  }
  const state = local ?? following;
  const [busy, setBusy] = useState(false);

  if (user?.id === userId) return null;

  const toggle = async () => {
    if (!user) {
      router.push(signUpHref(pathname));
      return;
    }
    const next = !state;
    setLocal(next);
    onChange?.(next, null);
    setBusy(true);
    try {
      const result = await setFollow(userId, next);
      setLocal(result.following);
      onChange?.(result.following, result.follower_count);
    } catch {
      setLocal(!next);
      onChange?.(!next, null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      title={state ? strings.follow.following : followsYou ? strings.follow.followBack : strings.follow.follow}
      icon={state ? 'user-check' : 'user-plus'}
      variant={state ? 'secondary' : 'primary'}
      size={size}
      disabled={busy}
      onPress={() => void toggle()}
      accessibilityLabel={state ? strings.follow.unfollowLabel : strings.follow.follow}
      style={style}
    />
  );
}
