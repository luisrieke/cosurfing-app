import { Platform } from 'react-native';

import { env } from './env';
import { screenshotJpegBase64 } from './photoUpload';
import { type PlaceReading, SCREENSHOT_MAX_SIDE } from './placeScreenshot';
import { strings } from './strings';
import { requireSupabase } from './supabase';

// On web the function is on the same site (also on deploy previews); the native apps call the live site.
const ENDPOINT = `${Platform.OS === 'web' ? '' : env.siteUrl}/api/read-place-screenshot`;

/** Facts read from screenshots of a place listing, or null when none could be read. */
export async function readPlaceScreenshots(uris: string[]): Promise<PlaceReading | null> {
  const { data } = await requireSupabase().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error(strings.suggest.screenshotSignIn);
  const images = [];
  for (const uri of uris) images.push({ data: await screenshotJpegBase64(uri, SCREENSHOT_MAX_SIDE), mediaType: 'image/jpeg' });
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ images }),
  });
  if (res.status === 401) throw new Error(strings.suggest.screenshotSignIn);
  if (!res.ok) throw new Error(strings.suggest.screenshotFailed);
  const body = (await res.json().catch(() => null)) as { place?: PlaceReading | null } | null;
  return body?.place ?? null;
}
