/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { cleanFinding, cleanValue, planChanges, sameValue, type CurrentPlace, type Finding } from './placeCheck.ts';

const place = (over: Partial<CurrentPlace> = {}): CurrentPlace => ({
  name: 'Café Kosmos',
  address: null,
  address_unconfirmed: null,
  website: null,
  phone: null,
  opening_hours: null,
  hours_source: null,
  wifi: 'unknown',
  outdoor_seating: null,
  wheelchair: null,
  lat: 54.3233,
  lng: 10.1228,
  locked_fields: [],
  ...over,
});

const found = (value: string, sources: Finding['sources'], confidence: Finding['confidence'] = 'high'): Finding => ({ value, sources, urls: [], confidence });

describe('cleanValue', () => {
  it('keeps only usable values', () => {
    assert.equal(cleanValue('website', 'kosmos-kiel.de/?utm_source=google'), 'https://kosmos-kiel.de/');
    assert.equal(cleanValue('website', 'not a url'), null);
    assert.equal(cleanValue('phone', '+49 431 123456'), '+49 431 123456');
    assert.equal(cleanValue('phone', 'call us'), null);
    assert.equal(cleanValue('wifi', 'Yes'), 'yes');
    assert.equal(cleanValue('wifi', 'free'), null);
    assert.equal(cleanValue('address', 'unknown'), null);
    assert.equal(cleanValue('location', '54.32331234, 10.1228'), '54.323312,10.122800');
  });
});

describe('sameValue', () => {
  it('ignores formatting differences', () => {
    assert.ok(sameValue('website', 'https://www.kosmos-kiel.de/', 'http://kosmos-kiel.de'));
    assert.ok(sameValue('phone', '+49 431 123456', '0431 123456'));
    assert.ok(sameValue('address', 'Brunswiker Str. 59, Kiel', 'Brunswiker Straße 59, 24103 Kiel, Germany'));
    assert.ok(!sameValue('address', 'Brunswiker Str. 59, Kiel', 'Brunswiker Str. 61, Kiel'));
    assert.ok(sameValue('location', '54.3233,10.1228', '54.3236,10.1229'));
    assert.ok(!sameValue('location', '54.3233,10.1228', '54.3263,10.1228'));
  });
});

describe('cleanFinding', () => {
  it('drops findings without a known source', () => {
    assert.equal(cleanFinding('phone', { value: '+49 431 123456', sources: ['instagram'], confidence: 'high' }), null);
    assert.deepEqual(cleanFinding('phone', { value: '+49 431 123456', sources: ['web', 'web'], confidence: 'sure' })?.sources, ['web']);
    assert.equal(cleanFinding('phone', { value: '+49 431 123456', sources: ['web'], confidence: 'sure' })?.confidence, 'low');
  });
});

describe('planChanges', () => {
  it('fills empty fields when a source besides Google Maps backs them', () => {
    const { changes } = planChanges(place(), {
      website: found('https://kosmos-kiel.de/', ['website', 'google_maps']),
      phone: found('+49 431 123456', ['google_maps']),
      wifi: found('yes', ['web'], 'medium'),
    });
    assert.deepEqual(
      changes.map((c) => [c.field, c.kind, c.auto]),
      [
        ['website', 'fill', true],
        ['phone', 'fill', false],
        ['wifi', 'fill', false],
      ],
    );
  });

  it('confirms matching values and corrects only with two anchored sources', () => {
    const { changes, confirmed } = planChanges(place({ address: 'Brunswiker Str. 59, Kiel', phone: '0431 111111', website: 'https://kosmos.de' }), {
      address: found('Brunswiker Straße 59, 24103 Kiel', ['website', 'google_maps']),
      phone: found('+49 431 123456', ['website', 'google_maps']),
      website: found('https://kosmos-kiel.de/', ['google_maps', 'web']),
    });
    assert.deepEqual(confirmed, ['address']);
    assert.deepEqual(
      changes.map((c) => [c.field, c.kind, c.auto]),
      [
        ['website', 'correct', false],
        ['phone', 'correct', true],
      ],
    );
  });

  it('never touches locked fields, team hours, names or pins on its own', () => {
    const { changes } = planChanges(place({ phone: '0431 111111', opening_hours: 'Mo-Fr 08:00-18:00', hours_source: 'team', locked_fields: ['phone'] }), {
      phone: found('+49 431 123456', ['website', 'osm']),
      opening_hours: found('Mo-Su 09:00-17:00', ['website', 'osm']),
      name: found('Kosmos Kaffee', ['website', 'osm']),
      location: found('54.3300,10.1228', ['website', 'osm']),
    });
    assert.deepEqual(
      changes.map((c) => [c.field, c.auto]),
      [
        ['name', false],
        ['location', false],
      ],
    );
  });

  it('replaces a reverse-geocoded address like an empty one', () => {
    const { changes } = planChanges(place({ address: 'Near Holstenstraße 1, Kiel', address_unconfirmed: true }), {
      address: found('Brunswiker Str. 59, 24103 Kiel', ['osm']),
    });
    assert.deepEqual(changes.map((c) => [c.kind, c.auto]), [['fill', true]]);
  });

  it('proposes closing a place, never closes it', () => {
    const { changes } = planChanges(place(), {}, { value: 'permanently_closed', confidence: 'high', sources: ['google_maps', 'web'], urls: [] });
    assert.deepEqual(changes.map((c) => [c.field, c.to, c.auto]), [['status', 'closed', false]]);
  });
});
