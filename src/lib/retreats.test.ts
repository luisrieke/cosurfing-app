/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  canReviewThisEdition,
  currentRetreats,
  formatRetreatDates,
  localIsoDate,
  ownRetreatDetails,
  parseGroupSize,
  parseIsoDate,
  parseLatLng,
  parsePriceAmount,
  retreatDetailRatings,
  retreatInputError,
  retreatPhase,
  retreatRatingAverage,
  summarizeRetreatDetails,
  type RetreatDetailEntry,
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
