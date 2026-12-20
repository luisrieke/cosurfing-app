import { lucideSvgMarkup } from '@/components/ui/lucide';
import { strings } from '@/lib/strings';
import { colors } from '@/lib/theme';
import type { MyPlaceContribution } from '@/lib/types';

import type { MapMarker, MarkerKind } from './types';

/** Feather (MIT) and Lucide (ISC) icon paths used for pins on all platforms. */
export const pinIconPaths: Record<MarkerKind, string> = {
  coworking:
    '<rect x="2" y="7" width="20" height="14" rx="2" ry="2"></rect><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"></path>',
  cafe: '<path d="M18 8h1a4 4 0 0 1 0 8h-1"></path><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="1" x2="6" y2="4"></line><line x1="10" y1="1" x2="10" y2="4"></line><line x1="14" y1="1" x2="14" y2="4"></line>',
  library:
    '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>',
  coliving: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>',
  active: lucideSvgMarkup('mountain'),
  hotel: lucideSvgMarkup('hotel'),
  retreat:
    '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>',
};

export function pinColor(category: MarkerKind, forbidden = false): string {
  return forbidden ? colors.workForbidden : colors[category];
}

export const FORBIDDEN_PIN_OPACITY = 0.35;

/** "2" … "9", then "9+": the badge on a pin that stands for several things. */
export function pinCountLabel(count: number | undefined): string | null {
  if (!count || count < 2) return null;
  return count > 9 ? '9+' : String(count);
}

export function pinRingColor(mine: MyPlaceContribution | undefined): string | null {
  if (mine === 'photos') return colors.mineWithPhotos;
  if (mine === 'reviewed' || mine === 'photoOnly') return colors.mineReviewed;
  return null;
}

export function pinLabel({
  name,
  category,
  mine,
  forbidden,
  dormant,
  count,
}: Pick<MapMarker, 'name' | 'category' | 'mine' | 'forbidden' | 'dormant' | 'count'>): string {
  if (count && count > 1 && category !== 'retreat') return strings.map.pinStack(name, count);
  if (forbidden) return strings.map.pinWorkForbidden(name);
  if (dormant) return strings.retreats.pinNothingSoon(name);
  if (count && count > 1) return strings.retreats.pinDates(name, count);
  if (mine === 'photos') return strings.map.pinMineWithPhotos(name);
  if (mine === 'reviewed') return strings.map.pinMineReviewed(name);
  if (mine === 'photoOnly') return strings.map.pinMinePhotoOnly(name);
  return name;
}
