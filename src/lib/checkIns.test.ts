/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addDays, checkInInputError, checkInWhen, countPeople, groupCheckIns, monthGrid, pickRangeDay, shiftMonth } from './checkIns.ts';

const today = '2027-03-10';

describe('checkInWhen', () => {
  it('treats the first and last day as present', () => {
    assert.equal(checkInWhen({ starts_on: '2027-03-10', ends_on: '2027-03-12' }, today), 'now');
    assert.equal(checkInWhen({ starts_on: '2027-03-01', ends_on: '2027-03-10' }, today), 'now');
  });
  it('splits past and upcoming', () => {
    assert.equal(checkInWhen({ starts_on: '2027-03-01', ends_on: '2027-03-09' }, today), 'past');
    assert.equal(checkInWhen({ starts_on: '2027-03-11', ends_on: '2027-03-20' }, today), 'upcoming');
  });
});

describe('groupCheckIns', () => {
  it('orders each group for reading', () => {
    const g = groupCheckIns(
      [
        { starts_on: '2027-01-01', ends_on: '2027-01-05' },
        { starts_on: '2027-02-01', ends_on: '2027-02-05' },
        { starts_on: '2027-05-01', ends_on: '2027-05-05' },
        { starts_on: '2027-04-01', ends_on: '2027-04-05' },
        { starts_on: '2027-03-01', ends_on: '2027-03-30' },
        { starts_on: '2027-03-09', ends_on: '2027-03-11' },
      ],
      today,
    );
    assert.deepEqual(g.past.map((c) => c.ends_on), ['2027-02-05', '2027-01-05']);
    assert.deepEqual(g.upcoming.map((c) => c.starts_on), ['2027-04-01', '2027-05-01']);
    assert.deepEqual(g.now.map((c) => c.ends_on), ['2027-03-11', '2027-03-30']);
  });
});

describe('checkInInputError', () => {
  it('accepts a normal stay', () => {
    assert.equal(checkInInputError({ starts_on: '2027-03-01', ends_on: '2027-03-14' }, today), null);
  });
  it('rejects bad and reversed dates', () => {
    assert.ok(checkInInputError({ starts_on: '2027-02-30', ends_on: '2027-03-01' }, today));
    assert.ok(checkInInputError({ starts_on: '2027-03-05', ends_on: '2027-03-01' }, today));
  });
  it('rejects stays over a year and plans more than two years ahead', () => {
    assert.ok(checkInInputError({ starts_on: '2027-01-01', ends_on: '2028-06-01' }, today));
    assert.ok(checkInInputError({ starts_on: '2029-06-01', ends_on: '2029-06-02' }, today));
  });
});

describe('helpers', () => {
  it('adds days across months', () => {
    assert.equal(addDays('2027-02-27', 3), '2027-03-02');
    assert.equal(addDays('nope', 3), '');
  });
  it('counts people once', () => {
    assert.equal(
      countPeople([
        { id: '1', user_id: 'a' },
        { id: '2', user_id: 'a' },
        { id: '3', user_id: null },
      ]),
      2,
    );
  });
});

describe('calendar', () => {
  it('pads a month to whole Monday-first weeks', () => {
    const g = monthGrid(2027, 3); // 1 March 2027 is a Monday
    assert.equal(g[0], '2027-03-01');
    assert.equal(g.length % 7, 0);
    assert.equal(g.filter(Boolean).length, 31);
    const feb = monthGrid(2026, 2); // 1 Feb 2026 is a Sunday
    assert.deepEqual(feb.slice(0, 7), [null, null, null, null, null, null, '2026-02-01']);
  });
  it('shifts months across years', () => {
    assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
    assert.deepEqual(shiftMonth(2027, 1, -1), { year: 2026, month: 12 });
  });
  it('picks a range in two taps and restarts before the start', () => {
    let r = pickRangeDay({ starts_on: '2027-03-01', ends_on: '2027-03-01' }, 'start', '2027-03-10');
    assert.deepEqual(r, { starts_on: '2027-03-10', ends_on: '2027-03-10', picking: 'end' });
    r = pickRangeDay(r, r.picking, '2027-03-14');
    assert.deepEqual(r, { starts_on: '2027-03-10', ends_on: '2027-03-14', picking: 'start' });
    assert.deepEqual(pickRangeDay({ starts_on: '2027-03-10', ends_on: '2027-03-10' }, 'end', '2027-03-05'), {
      starts_on: '2027-03-05',
      ends_on: '2027-03-05',
      picking: 'end',
    });
  });
});
