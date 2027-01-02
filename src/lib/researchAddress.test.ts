/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseAddress, pickAddressPoint, pickWithoutGps, streetKey } from '../../supabase/functions/research-places/address.ts';

const at = (street: string, lat: number, lng: number, postcode?: string, city?: string) => ({ street, lat, lng, postcode, city });

describe('parseAddress', () => {
  it('reads the number after or before the street', () => {
    assert.equal(parseAddress('Brunswiker Str. 59, 24103 Kiel')?.street, streetKey('Brunswiker Straße'));
    assert.equal(parseAddress('14 Rue Bernard Palissy, 75006 Paris')?.street, streetKey('rue Bernard Palissy'));
    assert.equal(parseAddress('Lessingpl. 1, 24116 Kiel')?.street, streetKey('Lessingplatz'));
  });
  it('splits ranges and keeps letters', () => {
    assert.ok(parseAddress('14-16 rue Bernard Palissy')?.numbers.includes('14'));
    assert.ok(parseAddress('Hauptstr. 5a, 69117 Heidelberg')?.numbers.includes('5a'));
  });
  it('gives up without a house number', () => {
    assert.equal(parseAddress('Ko Yao Noi, Ko Yao District, Phang Nga 82160, Thailand'), null);
    assert.equal(parseAddress(null), null);
  });
});

describe('pickAddressPoint', () => {
  const kiel = parseAddress('Möllingstraße 11, 24103 Kiel')!;
  it('takes the same street and postcode', () => {
    assert.equal(pickAddressPoint(kiel, 'Kiel', [at('Möllingstraße', 54.3226631, 10.1251015, '24103')])?.lat, 54.3226631);
  });
  it('refuses another postcode, a missing one and a similar street', () => {
    assert.equal(pickAddressPoint(kiel, 'Kiel', [at('Möllingstraße', 54.3, 10.1, '24999', 'Kiel')]), null);
    assert.equal(pickAddressPoint(kiel, 'Kiel', [at('Möllingstraße', 54.3, 10.1)]), null);
    assert.equal(pickAddressPoint(kiel, 'Kiel', [at('Alte Möllingstraße', 54.3, 10.1, '24103')]), null);
  });
  it('without a postcode needs the city, and one place only', () => {
    const p = parseAddress('Kanalstr. 1')!;
    assert.equal(pickAddressPoint(p, 'Weingarten', [at('Kanalstraße', 47.78, 9.6, '88214', 'Ravensburg')]), null);
    assert.ok(pickAddressPoint(p, 'Weingarten', [at('Kanalstraße', 47.8, 9.64, undefined, 'Weingarten')]));
    assert.equal(
      pickAddressPoint(p, 'Weingarten', [at('Kanalstraße', 47.8, 9.64, undefined, 'Weingarten'), at('Kanalstraße', 47.81, 9.66, undefined, 'Weingarten')]),
      null,
    );
  });
});

describe('pickWithoutGps', () => {
  const a = { lat: 54.32, lng: 10.13, score: 1 };
  const b = { lat: 54.34, lng: 10.15, score: 1 };
  it('picks the branch at the address', () => assert.equal(pickWithoutGps([a, b], { lat: 54.3401, lng: 10.15 }), b));
  it('picks nothing when no branch is at the address', () => assert.equal(pickWithoutGps([a], { lat: 54.36, lng: 10.2 }), undefined));
  it('picks nothing between equally good branches', () => assert.equal(pickWithoutGps([a, b], null), undefined));
  it('picks a clear winner', () => assert.equal(pickWithoutGps([a, { ...b, score: 0.7 }], null), a));
});
