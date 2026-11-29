import type { PlaceCategory } from './types';

export const PLACE_CATEGORIES: PlaceCategory[] = ['coworking', 'cafe', 'library', 'coliving', 'active', 'hotel'];

/**
 * Places built for something else (staying, climbing) where working there may need a booking, a
 * ticket or a membership: they say whether people without one can work there (non_guest_work).
 */
export function hasNonGuestAccess(category: PlaceCategory): boolean {
  return category === 'coliving' || category === 'active' || category === 'hotel';
}
