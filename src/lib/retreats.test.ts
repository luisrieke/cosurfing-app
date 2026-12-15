/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  canReviewThisEdition,
  combineRatings,
  currentRetreats,
  formatRetreatDates,
  localIsoDate,
  organizerRating,
  organizerSlug,
  ownRetreatDetails,
  parseGroupSize,
  parseIsoDate,
  parseLatLng,
  parsePriceAmount,
  popUpRating,
  popUpRatingsOutside,
  type Retreat,
  RETREAT_PIN_GAP_PX,
  RETREAT_PIN_SPREAD_ZOOM,
  type RetreatDetailEntry,
  retreatDetailRatings,
  retreatInputError,
  retreatPhase,
  type RetreatPlace,
  retreatRatingAverage,
  retreatSpots,
  spreadRetreatPins,
  summarizeRetreatDetails,
} from './retreats.ts';

const r = (starts_on: string, ends_on: string) => ({ starts_on, ends_on });

describe('retreatPhase', () => {
  it('counts down to an upcoming retreat', () => {
    assert.deepEqual(retreatPhase(r('2027-01-12', '2027-01-19'), '2027-01-10'), { kind: 'upcoming', days: 2 });
  });
  it('is ongoing from the first through the last day', () => {
    assert.deepEqual(retreatPhase(r('2027-01-12', '2027-01-19'), '2027-01-12'), { kind: 'ongoing', daysLeft: 7 });
    assert.deepEqual(retreatPhase(r('2027-01-12', '2027-01-19'), '2027-01-19'), { kind: 'ongoing', daysLeft: 0 });
  });
  it('ends the day after the last day', () => {
    assert.deepEqual(retreatPhase(r('2027-01-12', '2027-01-19'), '2027-01-20'), { kind: 'ended' });
  });
  it('treats broken dates as ended so they never linger', () => {
    assert.deepEqual(retreatPhase(r('2027-02-30', '2027-03-02'), '2027-01-01'), { kind: 'ended' });
  });
});

describe('currentRetreats', () => {
  it('drops ended retreats and sorts by start', () => {
    const list = [r('2027-03-01', '2027-03-08'), r('2026-12-01', '2026-12-05'), r('2026-12-10', '2026-12-20')];
    assert.deepEqual(currentRetreats(list, '2026-12-14'), [r('2026-12-10', '2026-12-20'), r('2027-03-01', '2027-03-08')]);
  });
});

describe('formatRetreatDates', () => {
  it('shortens ranges within a month, across months and across years', () => {
    assert.equal(formatRetreatDates('2027-01-12', '2027-01-19'), '12–19 Jan 2027');
    assert.equal(formatRetreatDates('2027-01-28', '2027-02-03'), '28 Jan – 3 Feb 2027');
    assert.equal(formatRetreatDates('2026-12-28', '2027-01-03'), '28 Dec 2026 – 3 Jan 2027');
    assert.equal(formatRetreatDates('2027-03-05', '2027-03-05'), '5 Mar 2027');
  });
});

describe('parsing', () => {
  it('parses strict ISO dates', () => {
    assert.equal(parseIsoDate('2027-01-02')! - parseIsoDate('2027-01-01')!, 1);
    assert.equal(parseIsoDate('2027-13-01'), null);
    assert.equal(parseIsoDate('12.01.2027'), null);
  });
  it('formats the local day', () => {
    assert.equal(localIsoDate(new Date(2027, 0, 5, 23, 30)), '2027-01-05');
  });
  it('reads coordinates and map links', () => {
    assert.deepEqual(parseLatLng('38.9637, -9.4174'), { lat: 38.9637, lng: -9.4174 });
    assert.deepEqual(parseLatLng('https://www.google.com/maps/@38.96,-9.41,15z'), { lat: 38.96, lng: -9.41 });
    assert.equal(parseLatLng('Ericeira'), null);
  });
  it('validates the admin form', () => {
    const ok = { name: 'Surf & Work', location_name: 'Ericeira, Portugal', lat: 38.96, lng: -9.41, starts_on: '2027-01-12', ends_on: '2027-01-19', url: null, source_url: null };
    assert.equal(retreatInputError(ok), null);
    assert.match(retreatInputError({ ...ok, ends_on: '2027-01-01' })!, /before/);
    assert.match(retreatInputError({ ...ok, ends_on: '2027-09-01' })!, /120 days/);
    assert.match(retreatInputError({ ...ok, url: 'instagram.com/x' })!, /https/);
  });
});

describe('reviews', () => {
  it('opens reviews of this edition on its first day', () => {
    assert.equal(canReviewThisEdition({ starts_on: '2027-06-20' }, '2027-06-19'), false);
    assert.equal(canReviewThisEdition({ starts_on: '2027-06-20' }, '2027-06-20'), true);
    assert.equal(canReviewThisEdition({ starts_on: 'soon' }, '2027-06-20'), false);
  });
  it('averages visible reviews only', () => {
    const rows = [
      { rating: 5, status: 'visible' as const, community_rating: 4, organization_rating: null, workspace_rating: null, accommodation_rating: null, value_rating: null },
      { rating: 4, status: 'visible' as const, community_rating: 5, organization_rating: 3, workspace_rating: null, accommodation_rating: null, value_rating: null },
      { rating: 1, status: 'pending' as const, community_rating: 1, organization_rating: 1, workspace_rating: null, accommodation_rating: null, value_rating: null },
    ];
    assert.equal(retreatRatingAverage(rows), 4.5);
    assert.equal(retreatRatingAverage([]), null);
    assert.deepEqual(retreatDetailRatings(rows), { community_rating: { avg: 4.5, count: 2 }, organization_rating: { avg: 3, count: 1 } });
  });
});

describe('summarizeRetreatDetails', () => {
  const e = (key: RetreatDetailEntry['key'], value: unknown, is_own = false): RetreatDetailEntry => ({ key, value, is_own, author_name: null, updated_at: '' });
  it('takes the majority for choices, newest answer on a tie', () => {
    const out = summarizeRetreatDetails([e('meals', 'some'), e('meals', 'all'), e('meals', 'all'), e('wifi', 'slow'), e('wifi', 'fast')]);
    assert.deepEqual(out, [
      { key: 'wifi', value: 'slow', agreeing: 1, total: 2 },
      { key: 'meals', value: 'all', agreeing: 2, total: 3 },
    ]);
  });
  it('averages group size and the price in the main currency', () => {
    const out = summarizeRetreatDetails([
      e('group_size', 30),
      e('group_size', 41),
      e('price', { amount: 1000, currency: 'EUR' }),
      e('price', { amount: 1500, currency: 'EUR' }),
      e('price', { amount: 9000, currency: 'USD' }),
    ]);
    assert.deepEqual(out, [
      { key: 'group_size', value: 36, agreeing: 2, total: 2 },
      { key: 'price', value: { amount: 1250, currency: 'EUR' }, agreeing: 2, total: 3 },
    ]);
  });
  it('ignores values the form never sends', () => {
    assert.deepEqual(summarizeRetreatDetails([e('meals', 'lots'), e('price', 12)]), []);
  });
  it('prefills the form with the own answers', () => {
    assert.deepEqual(ownRetreatDetails([e('meals', 'all', true), e('wifi', 'ok')]), { meals: 'all' });
  });
  it('parses the form inputs', () => {
    assert.equal(parseGroupSize(' 40 '), 40);
    assert.equal(parseGroupSize('1'), null);
    assert.equal(parseGroupSize('4.5'), null);
    assert.equal(parsePriceAmount('1,450'), 1450);
    assert.equal(parsePriceAmount('1450,50'), 1450.5);
    assert.equal(parsePriceAmount('1 450.50'), 1450.5);
    assert.equal(parsePriceAmount('free'), null);
  });
});

describe('organizerSlug', () => {
  it('makes url-safe slugs', () => {
    assert.equal(organizerSlug('Casa Basilico'), 'casa-basilico');
    assert.equal(organizerSlug('  Tursi Digital Nomads! '), 'tursi-digital-nomads');
    assert.equal(organizerSlug('Café Señor'), 'cafe-senor');
  });
});

describe('spreadRetreatPins', () => {
  const metersPerPx = (lat: number, zoom: number) => (78_271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const meters = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
    Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
  const matera = { lat: 40.6664, lng: 16.6043 };

  it('keeps a retreat where it is when nothing else is there', () => {
    const out = spreadRetreatPins([{ id: 'a', ...matera }], [{ lat: 40.7, lng: 16.7 }], 15);
    assert.deepEqual(out.get('a'), matera);
  });
  it('moves a retreat off a coliving at the same spot by one pin gap', () => {
    const out = spreadRetreatPins([{ id: 'a', ...matera }], [matera], 15);
    const shown = out.get('a')!;
    const gap = RETREAT_PIN_GAP_PX * metersPerPx(matera.lat, 15);
    assert.ok(Math.abs(meters(shown, matera) - gap) < 1);
  });
  it('fans out several editions in the same house without overlapping', () => {
    const parga = { lat: 39.2858, lng: 20.3998 };
    const out = spreadRetreatPins(
      [
        { id: 'spring', ...parga },
        { id: 'autumn', ...parga },
      ],
      [{ lat: 39.285257, lng: 20.399817 }],
      16,
    );
    const gap = RETREAT_PIN_GAP_PX * metersPerPx(parga.lat, 16);
    const spring = out.get('spring')!;
    const autumn = out.get('autumn')!;
    assert.ok(meters(spring, autumn) >= gap * 0.99);
    assert.ok(meters(spring, { lat: 39.285257, lng: 20.399817 }) >= gap * 0.99);
  });
  it('leaves retreats in nearby towns alone even when zoomed out', () => {
    const tursi = { lat: 40.2465, lng: 16.4716 };
    const out = spreadRetreatPins([{ id: 'm', ...matera }, { id: 't', ...tursi }], [], 4);
    assert.deepEqual(out.get('m'), matera);
    assert.deepEqual(out.get('t'), tursi);
  });
  it('keeps a stable offset at RETREAT_PIN_SPREAD_ZOOM while a live zoom would jump (Matera cafés)', () => {
    // Concept Lounge ~42 m and Piccolo Ristoro ~49 m — same cluster as the coliving, gap flips around zoom 16.
    const cafes = [
      { lat: 40.66602, lng: 16.60427 },
      { lat: 40.666549, lng: 16.603752 },
    ];
    const stable = spreadRetreatPins([{ id: 'a', ...matera }], cafes, RETREAT_PIN_SPREAD_ZOOM);
    const again = spreadRetreatPins([{ id: 'a', ...matera }], cafes, RETREAT_PIN_SPREAD_ZOOM);
    assert.deepEqual(stable.get('a'), again.get('a'));
    assert.ok(meters(stable.get('a')!, matera) > 1);
    const at15 = spreadRetreatPins([{ id: 'a', ...matera }], cafes, 15);
    const at16 = spreadRetreatPins([{ id: 'a', ...matera }], cafes, 16);
    assert.ok(meters(at15.get('a')!, at16.get('a')!) > 1, 'live zoom must not be used: pin would jump');
  });
});

describe('retreatSpots', () => {
  const parga: RetreatPlace = { id: 'p1', slug: 'coliving-parga', name: 'Coliving Parga', category: 'coliving', lat: 39.2853, lng: 20.3998, retreats_only: true };
  const retreat = (id: string, starts_on: string, ends_on: string, extra: Partial<Retreat> = {}): Retreat => ({
    id,
    slug: `retreat-${id}`,
    place_id: null,
    name: `Retreat ${id}`,
    organizer: null,
    organizer_id: null,
    organizer_ref: null,
    description: null,
    location_name: 'Somewhere',
    lat: 10,
    lng: 20,
    starts_on,
    ends_on,
    url: null,
    source_url: null,
    price_note: null,
    published: true,
    created_at: '2026-12-01T00:00:00Z',
    ...extra,
  });

  it('merges every date at one place into one spot, soonest first', () => {
    const spots = retreatSpots(
      [
        retreat('autumn', '2027-10-02', '2027-10-23', { place_id: 'p1', place: parga }),
        retreat('spring', '2027-05-09', '2027-05-30', { place_id: 'p1', place: parga }),
      ],
      [parga],
      '2026-12-15',
    );
    assert.equal(spots.length, 1);
    assert.equal(spots[0]!.id, 'p1');
    assert.equal(spots[0]!.name, 'Coliving Parga');
    assert.deepEqual(spots[0]!.retreats.map((r) => r.id), ['spring', 'autumn']);
  });

  it('is active only when a retreat runs or starts within the window', () => {
    const later = retreatSpots([retreat('a', '2029-05-09', '2029-05-30', { place_id: 'p1', place: parga })], [parga], '2026-12-15');
    assert.equal(later[0]!.active, false);
    const soon = retreatSpots([retreat('a', '2027-10-02', '2027-10-23', { place_id: 'p1', place: parga })], [parga], '2026-12-15');
    assert.equal(soon[0]!.active, true);
  });

  it('keeps a retreats-only place with nothing planned as a grey spot', () => {
    const spots = retreatSpots([retreat('old', '2026-06-01', '2026-06-20', { place_id: 'p1', place: parga })], [parga], '2026-12-15');
    assert.equal(spots.length, 1);
    assert.deepEqual(spots[0]!.retreats, []);
    assert.equal(spots[0]!.active, false);
  });

  it('groups retreats without a place by their coordinates', () => {
    const spots = retreatSpots(
      [retreat('a', '2027-01-10', '2027-01-20'), retreat('b', '2027-03-10', '2027-03-20', { lat: 10.00001 }), retreat('c', '2027-01-05', '2027-01-08', { lat: 11 })],
      [],
      '2026-12-15',
    );
    assert.deepEqual(spots.map((s) => s.retreats.map((r) => r.id)), [['c'], ['a', 'b']]);
  });
});

describe('organizerRating', () => {
  it('weights each place by its number of reviews', () => {
    const r = organizerRating([
      { rating_avg: 5, review_count: 3 },
      { rating_avg: 3, review_count: 1 },
      { rating_avg: null, review_count: 0 },
    ]);
    assert.deepEqual(r, { avg: 4.5, count: 4, rated: 2 });
  });

  it('is null while no place has a review', () => {
    assert.equal(organizerRating([{ rating_avg: null, review_count: 0 }]), null);
    assert.equal(organizerRating([]), null);
  });
});

describe('pop-up ratings on organizer pages', () => {
  const ratings = [
    { retreat_id: 'spring', place_id: 'parga', rating_avg: 5, review_count: 1 },
    { retreat_id: 'autumn', place_id: 'parga', rating_avg: 3, review_count: 1 },
    { retreat_id: 'padula', place_id: null, rating_avg: 4, review_count: 2 },
    { retreat_id: 'elsewhere', place_id: 'other-host', rating_avg: 2, review_count: 1 },
  ];

  it('leaves out pop-ups at places the list already rates', () => {
    assert.deepEqual(
      popUpRatingsOutside(ratings, ['parga']).map((r) => r.retreat_id),
      ['padula', 'elsewhere'],
    );
  });

  it('shares the rating of every edition at a place', () => {
    assert.deepEqual(popUpRating({ id: 'spring', place_id: 'parga' }, ratings), { rating_avg: 4, review_count: 2 });
  });

  it('rates a pop-up without a place on its own reviews', () => {
    assert.deepEqual(popUpRating({ id: 'padula', place_id: null }, ratings), { rating_avg: 4, review_count: 2 });
    assert.equal(popUpRating({ id: 'trecchina', place_id: null }, ratings), null);
  });
});

describe('combineRatings', () => {
  it('weights place and pop-up reviews by their counts', () => {
    assert.deepEqual(combineRatings({ rating_avg: 4, review_count: 1 }, { rating_avg: 5, review_count: 3 }), { rating_avg: 4.75, review_count: 4 });
  });

  it('uses the pop-up reviews alone when the place has none', () => {
    assert.deepEqual(combineRatings({ rating_avg: null, review_count: 0 }, { rating_avg: 4.5, review_count: 2 }), { rating_avg: 4.5, review_count: 2 });
  });

  it('is null while neither has a review', () => {
    assert.equal(combineRatings({ rating_avg: null, review_count: 0 }), null);
  });
});
