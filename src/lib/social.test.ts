/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  cleanProfileLinks,
  compactCount,
  flagEmoji,
  formatTripDates,
  parseTripDate,
  profileLinkLabel,
  profileLinkUrl,
  splitTrips,
  tripPlace,
  visibleProfileLinks,
} from './social.ts';

describe('profileLinkUrl', () => {
  it('turns handles into network URLs', () => {
    assert.equal(profileLinkUrl('instagram', '@jocelyn.nyc'), 'https://instagram.com/jocelyn.nyc');
    assert.equal(profileLinkUrl('tiktok', 'jocelyn'), 'https://www.tiktok.com/@jocelyn');
    assert.equal(profileLinkUrl('x', '@joce'), 'https://x.com/joce');
  });

  it('keeps URLs on the right network', () => {
    assert.equal(profileLinkUrl('instagram', 'instagram.com/jocelyn'), 'https://instagram.com/jocelyn');
    assert.equal(profileLinkUrl('x', 'https://twitter.com/joce'), 'https://twitter.com/joce');
    assert.equal(profileLinkUrl('linkedin', 'https://www.linkedin.com/in/joce/'), 'https://www.linkedin.com/in/joce/');
  });

  it('refuses URLs on other sites and junk', () => {
    assert.equal(profileLinkUrl('instagram', 'https://evil.example/jocelyn'), null);
    assert.equal(profileLinkUrl('instagram', 'not a handle'), null);
    assert.equal(profileLinkUrl('website', 'javascript:alert(1)'), null);
    assert.equal(profileLinkUrl('website', ''), null);
  });

  it('adds https to websites', () => {
    assert.equal(profileLinkUrl('website', 'jocelyn.com'), 'https://jocelyn.com/');
    assert.equal(profileLinkUrl('website', 'http://jocelyn.com/blog'), 'http://jocelyn.com/blog');
  });
});

describe('profile link labels', () => {
  it('shows handles and hosts', () => {
    assert.equal(profileLinkLabel('instagram', 'instagram.com/jocelyn'), '@jocelyn');
    assert.equal(profileLinkLabel('tiktok', '@jocelyn'), '@jocelyn');
    assert.equal(profileLinkLabel('linkedin', 'linkedin.com/in/joce'), '@joce');
    assert.equal(profileLinkLabel('website', 'https://www.jocelyn.com/'), 'jocelyn.com');
  });

  it('lists only usable links in a fixed order', () => {
    const links = visibleProfileLinks({ website: 'jocelyn.com', instagram: '@joce', x: 'bad handle!' });
    assert.deepEqual(
      links.map((l) => l.key),
      ['instagram', 'website'],
    );
  });

  it('cleans before saving', () => {
    assert.deepEqual(cleanProfileLinks({ instagram: '  @joce ', x: '   ' }), { instagram: '@joce' });
  });
});

describe('trip dates', () => {
  it('parses days and months', () => {
    assert.equal(parseTripDate('2027-03-14'), '2027-03-14');
    assert.equal(parseTripDate('2027-3-4'), '2027-03-04');
    assert.equal(parseTripDate('14.03.2027'), '2027-03-14');
    assert.equal(parseTripDate('2027-02'), '2027-02-01');
    assert.equal(parseTripDate('2027-02', 'end'), '2027-02-28');
    assert.equal(parseTripDate('02/2028', 'end'), '2028-02-29');
  });

  it('refuses impossible dates', () => {
    assert.equal(parseTripDate('2027-02-30'), null);
    assert.equal(parseTripDate('2027-13-01'), null);
    assert.equal(parseTripDate('soon'), null);
    assert.equal(parseTripDate(''), null);
  });

  it('formats ranges', () => {
    assert.equal(formatTripDates('2027-03-14', '2027-03-20'), '14–20 Mar 2027');
    assert.equal(formatTripDates('2027-03-28', '2027-04-02'), '28 Mar – 2 Apr 2027');
    assert.equal(formatTripDates('2026-12-28', '2027-01-03'), '28 Dec 2026 – 3 Jan 2027');
    assert.equal(formatTripDates('2027-03-14', null), 'from 14 Mar 2027');
  });

  it('splits into now, upcoming and past', () => {
    const trips = [
      { id: 'a', starts_on: '2026-01-01', ends_on: '2026-01-10' },
      { id: 'b', starts_on: '2026-12-10', ends_on: '2026-12-20' },
      { id: 'c', starts_on: '2027-05-01', ends_on: null },
      { id: 'd', starts_on: '2027-02-01', ends_on: '2027-02-05' },
      { id: 'e', starts_on: '2026-11-01', ends_on: null },
    ];
    const { now, upcoming, past } = splitTrips(trips, '2026-12-17');
    assert.deepEqual(now.map((t) => t.id), ['b', 'e']);
    assert.deepEqual(upcoming.map((t) => t.id), ['d', 'c']);
    assert.deepEqual(past.map((t) => t.id), ['a']);
  });
});

describe('small helpers', () => {
  it('draws flags', () => {
    assert.equal(flagEmoji('us'), '🇺🇸');
    assert.equal(flagEmoji(null), '');
  });

  it('names places', () => {
    assert.equal(tripPlace({ name: 'Lisbon', country_name: 'Portugal' }), 'Lisbon, Portugal');
    assert.equal(tripPlace({ name: 'Singapore', country_name: 'Singapore' }), 'Singapore');
  });

  it('compacts counts', () => {
    assert.equal(compactCount(950), '950');
    assert.equal(compactCount(1250), '1.2K');
    assert.equal(compactCount(12_400), '12K');
    assert.equal(compactCount(1_450_000), '1.4M');
  });
});
