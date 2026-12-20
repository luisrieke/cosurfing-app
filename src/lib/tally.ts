import type { City, Place } from '@/lib/types';

// Tally fills hidden fields (and fields with a matching pre-populate name) from query params.
export function tallyUrl(base: string, params: Record<string, string>) {
  const query = Object.entries(params)
    .filter(([, v]) => v)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return `${base}${base.includes('?') ? '&' : '?'}${query}`;
}

/**
 * The embed variant of a share link (`/r/<id>` → `/embed/<id>`): no Tally title (the page has its own),
 * transparent so the page background shows through, and growing with the form.
 */
export function tallyEmbedUrl(url: string) {
  return tallyUrl(url.replace('tally.so/r/', 'tally.so/embed/'), {
    hideTitle: '1',
    transparentBackground: '1',
    dynamicHeight: '1',
    alignLeft: '1',
  });
}

export function placeFormParams(
  place: Place & { city: City },
  user: { id: string; email?: string | null } | null,
): Record<string, string> {
  return inquiryFormParams({ id: place.id, slug: place.slug, name: place.name, city: place.city.name }, user);
}

/** Which request form a button opens: the general one to the Cosurfing team, or availability at a coworking. */
export type InquiryForm = 'reach_out' | 'availability';

/** Answer options of "What are you looking for?" in the availability form; `plan` preselects one. */
export type AvailabilityPlan = 'Day pass' | 'Flex desk' | 'Fixed desk' | 'Private office' | 'Meeting room';

/**
 * Hidden fields of the reach-out form. `slug` is the page path for organizers and pop-ups
 * (`organizers/…`, `retreat/…`), which have no place id.
 */
export function inquiryFormParams(
  subject: { id?: string | null; slug: string; name: string; city?: string | null },
  user: { id: string; email?: string | null } | null,
): Record<string, string> {
  return {
    place_id: subject.id ?? '',
    place_slug: subject.slug,
    place_name: subject.name,
    city: subject.city ?? '',
    user_id: user?.id ?? '',
    email: user?.email ?? '',
  };
}

/** The availability form takes the reach-out fields plus the preselected plan. */
export function availabilityFormParams(
  subject: { id?: string | null; slug: string; name: string; city?: string | null },
  user: { id: string; email?: string | null } | null,
  plan?: AvailabilityPlan | null,
): Record<string, string> {
  return { ...inquiryFormParams(subject, user), plan: plan ?? '' };
}
