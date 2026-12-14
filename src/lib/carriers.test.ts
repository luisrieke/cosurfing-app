/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { carriersFor, normalizeCarrier } from './carriers.ts';

describe('carriersFor', () => {
  it('lists the carriers of the country and travel eSIMs', () => {
    const { local, esim } = carriersFor('de');
    assert.deepEqual(local, ['Telekom', 'Vodafone', 'O2', '1&1']);
    assert.ok(esim.includes('Airalo'));
  });

  it('has no local carriers for unknown countries', () => {
    assert.deepEqual(carriersFor('XX').local, []);
    assert.deepEqual(carriersFor(null).local, []);
  });
});

describe('normalizeCarrier', () => {
  it('maps spellings to the standard name', () => {
    assert.equal(normalizeCarrier(' telekom ', 'DE'), 'Telekom');
    assert.equal(normalizeCarrier('Deutsche Telekom', 'DE'), 'Telekom');
    assert.equal(normalizeCarrier('Free mobile (Internet provider)', 'FR'), 'Free');
    assert.equal(normalizeCarrier('o2', 'DE'), 'O2');
    assert.equal(normalizeCarrier('1und1', 'DE'), '1&1');
    assert.equal(normalizeCarrier('Vodafone Mobile', 'ES'), 'Vodafone');
  });

  it('prefers carriers of the place country', () => {
    assert.equal(normalizeCarrier('T-Mobile', 'DE'), 'Telekom');
    assert.equal(normalizeCarrier('T-Mobile', 'US'), 'T-Mobile');
  });

  it('finds carriers from other countries', () => {
    assert.equal(normalizeCarrier('movistar', 'DE'), 'Movistar');
    assert.equal(normalizeCarrier('airalo', null), 'Airalo');
  });

  it('keeps unknown carriers as typed', () => {
    assert.equal(normalizeCarrier('  My Local SIM ', 'DE'), 'My Local SIM');
    assert.equal(normalizeCarrier('   ', 'DE'), '');
  });
});
