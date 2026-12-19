/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { type ActivityEvent, activityNames, activitySection, badgeCount, groupActivity } from './activity.ts';

const NOW = new Date(2026, 11, 18, 10, 0).getTime();

function at(daysAgo: number, hour = 9): string {
  const d = new Date(NOW);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

function event(over: Partial<ActivityEvent>): ActivityEvent {
  return {
    kind: 'post_like',
    created_at: at(0),
    is_new: false,
    actor_id: 'a',
    actor_name: 'Anna',
    actor_avatar_path: null,
    actor_followed: false,
    target_key: 'post:p1',
    place_slug: 'cafe',
    place_name: 'Café',
    retreat_slug: null,
    retreat_name: null,
    thumb_path: null,
    ...over,
  };
}

describe('activitySection', () => {
  it('puts unseen events first, then by local day', () => {
    assert.equal(activitySection({ created_at: at(40), is_new: true }, NOW), 'new');
    assert.equal(activitySection({ created_at: at(0), is_new: false }, NOW), 'today');
    assert.equal(activitySection({ created_at: at(1, 23), is_new: false }, NOW), 'yesterday');
    assert.equal(activitySection({ created_at: at(5), is_new: false }, NOW), 'week');
    assert.equal(activitySection({ created_at: at(20), is_new: false }, NOW), 'month');
    assert.equal(activitySection({ created_at: at(60), is_new: false }, NOW), 'earlier');
  });
});

describe('groupActivity', () => {
  it('groups likes on the same post within a section, newest member first', () => {
    const sections = groupActivity(
      [
        event({ actor_id: 'a', actor_name: 'Anna', created_at: at(0, 8) }),
        event({ actor_id: 'b', actor_name: 'Ben', created_at: at(0, 9) }),
        event({ actor_id: 'c', actor_name: 'Cleo', target_key: 'post:p2', created_at: at(0, 7) }),
      ],
      NOW,
    );
    assert.equal(sections.length, 1);
    assert.equal(sections[0]?.key, 'today');
    assert.deepEqual(
      sections[0]?.groups.map((g) => g.actors.map((a) => a.name)),
      [['Ben', 'Anna'], ['Cleo']],
    );
  });

  it('keeps every follow as its own row and orders sections', () => {
    const sections = groupActivity(
      [
        event({ kind: 'follow', target_key: null, actor_id: 'a', created_at: at(3) }),
        event({ kind: 'follow', target_key: null, actor_id: 'b', created_at: at(3, 10) }),
        event({ kind: 'photo_like', target_key: 'photo:1', is_new: true, created_at: at(0) }),
      ],
      NOW,
    );
    assert.deepEqual(sections.map((s) => s.key), ['new', 'week']);
    assert.equal(sections[1]?.groups.length, 2);
  });

  it('groups members who joined the same trip and keeps the trip', () => {
    const [section] = groupActivity(
      [
        event({ kind: 'trip_joined', target_key: 'trip:t1', trip_id: 't1', trip_name: 'Paris, France', actor_id: 'a', created_at: at(0, 8) }),
        event({ kind: 'trip_joined', target_key: 'trip:t1', trip_id: 't1', trip_name: 'Paris, France', actor_id: 'b', created_at: at(0, 9) }),
        event({ kind: 'trip_invite', target_key: 'trip:t2', trip_id: 't2', trip_name: 'Horsens, Denmark', actor_id: 'a', created_at: at(0, 7) }),
      ],
      NOW,
    );
    assert.deepEqual(
      section?.groups.map((g) => [g.kind, g.trip_id, g.trip_name, g.actors.length]),
      [
        ['trip_joined', 't1', 'Paris, France', 2],
        ['trip_invite', 't2', 'Horsens, Denmark', 1],
      ],
    );
  });

  it('does not repeat a member who liked twice', () => {
    const [section] = groupActivity([event({ created_at: at(0, 8) }), event({ created_at: at(0, 9) })], NOW);
    assert.equal(section?.groups[0]?.actors.length, 1);
  });
});

describe('activityNames', () => {
  it('names up to two members and counts the rest', () => {
    assert.deepEqual(activityNames([{ name: 'A' }]), { names: ['A'], others: 0 });
    assert.deepEqual(activityNames([{ name: 'A' }, { name: 'B' }]), { names: ['A', 'B'], others: 0 });
    assert.deepEqual(activityNames([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }]), { names: ['A', 'B'], others: 2 });
  });
});

describe('badgeCount', () => {
  it('caps at 9+', () => {
    assert.equal(badgeCount(4), '4');
    assert.equal(badgeCount(12), '9+');
  });
});
