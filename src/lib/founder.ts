import type { User } from '@supabase/supabase-js';

import { supabase } from './supabase';

/** Luis Rieke, founder of Cosurfing. Every member is asked once whether they want to follow him. */
export const FOUNDER_ID = '45a865e4-3bae-404b-968d-9a50cad3a232';
export const FOUNDER_NAME = 'Luis Rieke';

export function founderAsked(user: User | null): boolean {
  return Boolean((user?.user_metadata as { founder_follow_asked_at?: string } | undefined)?.founder_follow_asked_at);
}

/** Remembers the answer (yes or no) so the question is not asked again on any device. */
export async function markFounderAsked(): Promise<void> {
  await supabase?.auth.updateUser({ data: { founder_follow_asked_at: new Date().toISOString() } });
}
