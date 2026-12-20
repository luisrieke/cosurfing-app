import { Platform, Share } from 'react-native';

import { env } from './env';

/** An absolute cosurfing.app link for an in-app path such as "/u/<id>". */
export function siteLink(path: string): string {
  return `${env.siteUrl.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Shares a link with the system share sheet (phones, and browsers that have one) and falls back to
 * copying it on desktop browsers. Resolves to "copied" when the link went to the clipboard, so the
 * button can say so, "shared" when the sheet opened, and "failed" otherwise.
 */
export async function shareLink(url: string, title: string, text?: string): Promise<'shared' | 'copied' | 'failed'> {
  if (Platform.OS === 'web') {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    if (nav?.share && coarse) {
      try {
        await nav.share({ url, title, text });
        return 'shared';
      } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return 'shared';
      }
    }
    if (nav?.clipboard) {
      try {
        await nav.clipboard.writeText(url);
        return 'copied';
      } catch {
        return 'failed';
      }
    }
    return 'failed';
  }
  try {
    await Share.share(Platform.OS === 'ios' ? { url, message: text ?? title } : { message: text ? `${text}\n${url}` : url, title });
    return 'shared';
  } catch {
    return 'failed';
  }
}
