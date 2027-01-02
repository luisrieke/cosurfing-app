/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  firstName,
  inviterFromSegment,
  looksLikeEmail,
  reviewInviteOutcome,
  reviewInvitePath,
  tokenFromSegment,
  tripJoinPath,
  whatsAppShareUrl,
} from './invites.ts';

const USER = '45a865e4-3bae-404b-968d-9a50cad3a232';

describe('reviewInvitePath', () => {
  it('puts the place and the inviter into the path', () => {
    assert.equal(reviewInvitePath('sunny-cafe-lisbon', USER), `/place/sunny-cafe-lisbon/invite/${USER}`);
  });
});

describe('inviterFromSegment', () => {
  it('reads the user id back', () => {
    assert.equal(inviterFromSegment(USER.toUpperCase()), USER);
  });

  it('rejects anything that is not a user id', () => {
    assert.equal(inviterFromSegment('luis'), null);
    assert.equal(inviterFromSegment(undefined), null);
    assert.equal(inviterFromSegment(`${USER}x`), null);
  });
});

describe('whatsAppShareUrl', () => {
  it('encodes message and link into one text', () => {
    assert.equal(whatsAppShareUrl('Hi & bye', 'https://cosurfing.app/x'), 'https://wa.me/?text=Hi%20%26%20bye%20https%3A%2F%2Fcosurfing.app%2Fx');
  });
});

describe('firstName', () => {
  it('keeps only the first word', () => {
    assert.equal(firstName(' Luis  Rieke '), 'Luis');
    assert.equal(firstName('Anna'), 'Anna');
  });
});

describe('trip join links', () => {
  it('round-trips the token through the path', () => {
    const path = tripJoinPath(USER);
    assert.equal(path, `/trip/join/${USER}`);
    assert.equal(tokenFromSegment(path.split('/').pop()), USER);
  });

  it('rejects segments that are not tokens', () => {
    assert.equal(tokenFromSegment('abc'), null);
    assert.equal(tokenFromSegment(undefined), null);
  });
});

describe('looksLikeEmail', () => {
  it('accepts plain addresses', () => {
    assert.equal(looksLikeEmail(' anna@example.com '), true);
    assert.equal(looksLikeEmail('a.b+trip@mail.co.uk'), true);
  });

  it('rejects names and broken addresses', () => {
    assert.equal(looksLikeEmail('Anna'), false);
    assert.equal(looksLikeEmail('anna@example'), false);
    assert.equal(looksLikeEmail('anna @example.com'), false);
  });
});

describe('reviewInviteOutcome', () => {
  it('counts new invites and keeps earlier ones as invited', () => {
    const out = reviewInviteOutcome([
      { user_id: 'a', result: 'invited' },
      { user_id: 'b', result: 'already_invited' },
      { user_id: 'c', result: 'already_reviewed' },
      { user_id: 'd', result: 'invalid_user' },
    ]);
    assert.deepEqual(out, { invited: ['a', 'b'], sent: 1, alreadyReviewed: ['c'], limit: null });
  });

  it('reports the most important limit that was hit', () => {
    assert.equal(reviewInviteOutcome([{ user_id: 'a', result: 'recipient_limit' }]).limit, 'recipient_limit');
    assert.equal(
      reviewInviteOutcome([
        { user_id: 'a', result: 'recipient_limit' },
        { user_id: 'b', result: 'rate_limited' },
      ]).limit,
      'rate_limited',
    );
    assert.equal(
      reviewInviteOutcome([
        { user_id: 'a', result: 'rate_limited' },
        { user_id: 'b', result: 'place_limit' },
      ]).limit,
      'place_limit',
    );
  });

  it('handles an empty answer', () => {
    assert.deepEqual(reviewInviteOutcome([]), { invited: [], sent: 0, alreadyReviewed: [], limit: null });
  });
});
