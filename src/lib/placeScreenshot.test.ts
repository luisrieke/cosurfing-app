/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parsePlaceReading } from './placeScreenshot.ts';

const closedWeek = { mo: [], tu: [], we: [], th: [], fr: [], sa: [], su: [] };

describe('parsePlaceReading', () => {
  it('returns nothing for screenshots that are not a place listing', () => {
    assert.equal(parsePlaceReading({ is_place_listing: false, name: 'Café Example' }), null);
    assert.equal(parsePlaceReading({ is_place_listing: true }), null);
  });

  it('takes over the facts shown', () => {
    const r = parsePlaceReading({
      is_place_listing: true,
      name: '  Café   Example ',
      category: 'cafe',
      address: 'Jægergårdsgade 10, 8000 Aarhus C',
      city: 'Aarhus',
      country_code: 'dk',
      country: 'Denmark',
      phone: '+45 12 34 56 78',
      website: 'cafe-example.dk',
      price_level: 2,
      wheelchair: 'limited',
      outdoor_seating: 'yes',
    });
    assert.deepEqual(r, {
      name: 'Café Example',
      category: 'cafe',
      address: 'Jægergårdsgade 10, 8000 Aarhus C',
      city: 'Aarhus',
      countryCode: 'DK',
      country: 'Denmark',
      phone: '+45 12 34 56 78',
      website: 'cafe-example.dk',
      priceLevel: 2,
      wheelchair: 'limited',
      outdoorSeating: 'yes',
    });
  });

  it('drops values that are not valid', () => {
    const r = parsePlaceReading({
      is_place_listing: true,
      name: 'Café Example',
      category: 'restaurant',
      country_code: 'Denmark',
      phone: 'call us',
      website: 'g.page/cafe-example',
      price_level: 4,
      wheelchair: 'unknown',
      outdoor_seating: 'maybe',
    });
    assert.deepEqual(r, { name: 'Café Example' });
    assert.equal(parsePlaceReading({ is_place_listing: true, name: 'x', website: 'https://maps.google.com/?cid=1' })?.website, undefined);
    assert.equal(parsePlaceReading({ is_place_listing: true, name: 'x', website: 'javascript:alert(1)' })?.website, undefined);
  });

  it('reads the weekly hours, including lunch breaks, overnight and 24 hours', () => {
    const r = parsePlaceReading({
      is_place_listing: true,
      hours_shown: true,
      ...closedWeek,
      mo: ['08:00-12:00', '13:00-18:00'],
      fr: ['20:00-02:00'],
      sa: ['00:00-24:00'],
      su: ['9:30-17:00'],
    });
    assert.deepEqual(r?.hours, {
      ...closedWeek,
      mo: [
        [480, 720],
        [780, 1080],
      ],
      fr: [[1200, 1560]],
      sa: [[0, 1440]],
      su: [[570, 1020]],
    });
  });

  it('leaves the hours out unless the whole week is shown and valid', () => {
    assert.equal(parsePlaceReading({ is_place_listing: true, name: 'x', hours_shown: false, ...closedWeek, mo: ['08:00-18:00'] })?.hours, undefined);
    assert.equal(parsePlaceReading({ is_place_listing: true, name: 'x', hours_shown: true, ...closedWeek, mo: ['8 am - 6 pm'] })?.hours, undefined);
    assert.equal(parsePlaceReading({ is_place_listing: true, name: 'x', hours_shown: true, ...closedWeek, mo: ['08:00-12:00', '11:00-18:00'] })?.hours, undefined);
    assert.equal(parsePlaceReading({ is_place_listing: true, name: 'x', hours_shown: true, ...closedWeek })?.hours, undefined);
  });
});
