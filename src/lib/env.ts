function read(name: string, value: string | undefined): string {
  return (value ?? '').trim();
}

export const env = {
  supabaseUrl: read('EXPO_PUBLIC_SUPABASE_URL', process.env.EXPO_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: read('EXPO_PUBLIC_SUPABASE_ANON_KEY', process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY),
  siteUrl:
    read('EXPO_PUBLIC_SITE_URL', process.env.EXPO_PUBLIC_SITE_URL) || 'https://cosurfing.app',
  showExamplePlaces:
    read('EXPO_PUBLIC_SHOW_EXAMPLE_PLACES', process.env.EXPO_PUBLIC_SHOW_EXAMPLE_PLACES) === 'true',
  ownerFormUrl:
    read('EXPO_PUBLIC_OWNER_FORM_URL', process.env.EXPO_PUBLIC_OWNER_FORM_URL) || 'https://tally.so/r/o9Djeb',
  reachOutFormUrl:
    read('EXPO_PUBLIC_REACHOUT_FORM_URL', process.env.EXPO_PUBLIC_REACHOUT_FORM_URL) || 'https://tally.so/r/BEpeY4',
  /** "Check availability" on coworking pages; the booking-request edge function forwards it to the venue. */
  availabilityFormUrl:
    read('EXPO_PUBLIC_AVAILABILITY_FORM_URL', process.env.EXPO_PUBLIC_AVAILABILITY_FORM_URL) || 'https://tally.so/r/WJoVja',
};

export const isSupabaseConfigured = Boolean(env.supabaseUrl && env.supabaseAnonKey);

