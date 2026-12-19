/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { firstName, inviterFromSegment, reviewInvitePath, whatsAppShareUrl } from './invites.ts';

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
