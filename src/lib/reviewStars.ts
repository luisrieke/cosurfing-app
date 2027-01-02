import { strings } from './strings';
import type { ReviewInput } from './types';

export type DetailRatingKey =
  | 'wifi_rating'
  | 'power_rating'
  | 'quiet_rating'
  | 'comfort_rating'
  | 'value_rating'
  | 'staff_rating'
  | 'welcome_rating';

/** The star ratings of a review: the overall one plus the optional details. */
export type ReviewStars = Pick<ReviewInput, 'rating' | DetailRatingKey>;

export const DETAIL_RATINGS: { key: DetailRatingKey; label: string }[] = [
  { key: 'wifi_rating', label: strings.review.wifi },
  { key: 'power_rating', label: strings.review.power },
  { key: 'quiet_rating', label: strings.review.quiet },
  { key: 'comfort_rating', label: strings.review.comfort },
  { key: 'value_rating', label: strings.review.value },
  { key: 'staff_rating', label: strings.review.staff },
  { key: 'welcome_rating', label: strings.review.welcome },
];

export const NO_STARS: ReviewStars = {
  rating: 0,
  wifi_rating: null,
  power_rating: null,
  quiet_rating: null,
  comfort_rating: null,
  value_rating: null,
  staff_rating: null,
  welcome_rating: null,
};

export function pickStars(review: ReviewStars): ReviewStars {
  return {
    rating: review.rating,
    wifi_rating: review.wifi_rating,
    power_rating: review.power_rating,
    quiet_rating: review.quiet_rating,
    comfort_rating: review.comfort_rating,
    value_rating: review.value_rating,
    staff_rating: review.staff_rating,
    welcome_rating: review.welcome_rating,
  };
}
