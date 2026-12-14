/**
 * A place opened from the map carries `?from=map`, and every screen hanging off the place page
 * (review, Wi‑Fi, costs, hours, report) hands it back on return, so the place page keeps offering
 * "Back to map" instead of the city ranking.
 */
export const FROM_MAP = 'map';

type MapView = { lat: number; lng: number; zoom: number };

let lastView: MapView | null = null;

export function rememberMapView(view: MapView) {
  lastView = view;
}

export function placeHref(slug: string, from?: string | null): `/place/${string}` {
  return from === FROM_MAP ? `/place/${slug}?from=${FROM_MAP}` : `/place/${slug}`;
}

/** Appends `from=map` to a place sub-screen path that may already have a query string. */
export function withFrom<T extends string>(href: T, from?: string | null): T {
  if (from !== FROM_MAP) return href;
  return `${href}${href.includes('?') ? '&' : '?'}from=${FROM_MAP}` as T;
}

export function mapHref(v: MapView): `/?${string}` {
  return `/?lat=${v.lat.toFixed(5)}&lng=${v.lng.toFixed(5)}&zoom=${Math.round(v.zoom * 100) / 100}`;
}

/** The view the user left the map at in this session; null after a reload or a shared link. */
export function lastMapView(): MapView | null {
  return lastView;
}
