/**
 * The demo account for App Store and Google Play reviewers. They cannot read the sign-in code we
 * email, so this one address signs in with a password instead. It is a normal member without any
 * extra rights. The password lives only in Supabase Auth and the two store consoles, never in the
 * code. Setup and rotation: docs/app-store-release.md.
 */
export const REVIEW_ACCOUNT_EMAIL = 'review@cosurfing.app';

export function isReviewAccount(email: string): boolean {
  return email.trim().toLowerCase() === REVIEW_ACCOUNT_EMAIL;
}
