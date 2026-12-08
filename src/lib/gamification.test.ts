/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { awardPeriodLabel, daysLeftInWeek, nextMilestone, streakState } from './gamification.ts';

describe('streakState', () => {
  it('has no streak without weeks', () => {
    assert.equal(streakState({ streak_weeks: 0, active_this_week: false }), 'none');
  });
  it('is safe once this week counts', () => {
    assert.equal(streakState({ streak_weeks: 3, active_this_week: true }), 'safe');
  });
  it('is at risk when only last week counts', () => {
    assert.equal(streakState({ streak_weeks: 3, active_this_week: false }), 'at_risk');
  });
});

describe('daysLeftInWeek', () => {
  it('counts Berlin days to Sunday night', () => {
    // Monday 7 Dec 2026, 02:30 in Berlin (01:30 UTC)
    assert.equal(daysLeftInWeek(new Date('2026-12-07T01:30:00Z')), 7);
    // Sunday 13 Dec 2026, 23:30 in Berlin (22:30 UTC)
    assert.equal(daysLeftInWeek(new Date('2026-12-13T22:30:00Z')), 1);
    // Sunday 23:30 UTC is already Monday in Berlin
    assert.equal(daysLeftInWeek(new Date('2026-12-13T23:30:00Z')), 7);
    // Thursday
    assert.equal(daysLeftInWeek(new Date('2026-12-10T12:00:00Z')), 4);
  });
});

describe('nextMilestone', () => {
  it('returns the next streak badge', () => {
    assert.equal(nextMilestone(0), 2);
    assert.equal(nextMilestone(2), 4);
    assert.equal(nextMilestone(11), 12);
    assert.equal(nextMilestone(52), null);
  });
});

describe('awardPeriodLabel', () => {
  it('names the month or the year', () => {
    assert.equal(awardPeriodLabel({ period: 'month', period_start: '2026-11-01' }), 'November 2026');
    assert.equal(awardPeriodLabel({ period: 'month', period_start: '2027-01-01' }), 'January 2027');
    assert.equal(awardPeriodLabel({ period: 'year', period_start: '2026-01-01' }), '2026');
  });
});
