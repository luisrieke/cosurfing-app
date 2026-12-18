/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { factVotes, leadingVote, voteId, withOwnVote } from './factVotes.ts';
import type { PlaceFactEntry } from './types.ts';

function entry(value: PlaceFactEntry['value'], extra: Partial<PlaceFactEntry> = {}): PlaceFactEntry {
  return {
    key: 'power_outlets',
    value,
    pending_value: null,
    status: 'approved',
    pending_delete: false,
    author_name: 'A',
    is_own: false,
    updated_at: '2026-12-01T00:00:00Z',
    ...extra,
  };
}

describe('factVotes', () => {
  it('counts approved answers of others and the own answer', () => {
    const v = factVotes(
      [
        entry('plenty'),
        entry('plenty'),
        entry('none', { status: 'pending' }),
        entry('some', { is_own: true, status: 'pending' }),
        entry('plenty', { key: 'calls' }),
      ],
      'power_outlets',
    );
    assert.equal(v.counts.get(voteId('plenty')), 2);
    assert.equal(v.counts.get(voteId('some')), 1);
    assert.equal(v.counts.get(voteId('none')), undefined);
    assert.equal(v.mine, 'some');
    assert.equal(v.minePending, true);
  });

  it('uses the own change under review and drops own removals and rejections', () => {
    assert.equal(factVotes([entry('plenty', { is_own: true, pending_value: 'none' })], 'power_outlets').mine, 'none');
    assert.equal(factVotes([entry('plenty', { is_own: true, pending_delete: true })], 'power_outlets').mine, null);
    const rejected = factVotes([entry('plenty', { is_own: true, status: 'rejected' })], 'power_outlets');
    assert.equal(rejected.mine, null);
    assert.equal(rejected.counts.size, 0);
  });
});

describe('leadingVote', () => {
  const options = ['plenty', 'some', 'none'];
  it('picks the answer with most votes', () => {
    const v = factVotes([entry('none'), entry('some'), entry('none')], 'power_outlets');
    assert.equal(leadingVote(v, options, 'plenty'), 'none');
  });
  it('breaks ties with the fallback, then the option order', () => {
    const v = factVotes([entry('none'), entry('some')], 'power_outlets');
    assert.equal(leadingVote(v, options, 'none'), 'none');
    assert.equal(leadingVote(v, options, null), 'some');
  });
  it('falls back without votes', () => {
    const v = factVotes([], 'power_outlets');
    assert.equal(leadingVote(v, options, 'some'), 'some');
    assert.equal(leadingVote(v, options, 'unknown'), null);
    assert.equal(leadingVote(v, [true, false], false), false);
  });
});

describe('withOwnVote', () => {
  it('replaces and removes the own answer', () => {
    const start = [entry('plenty'), entry('some', { is_own: true })];
    const changed = withOwnVote(start, 'power_outlets', 'none');
    assert.equal(factVotes(changed, 'power_outlets').mine, 'none');
    assert.equal(changed.length, 2);
    const removed = withOwnVote(changed, 'power_outlets', null);
    assert.equal(factVotes(removed, 'power_outlets').mine, null);
    assert.equal(removed.length, 1);
  });
});
