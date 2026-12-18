/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { postKeyFromSegment, postPath } from './posts.ts';

const KEY = '45a865e4-3bae-404b-968d-9a50cad3a232:339b9522-d401-4c68-8567-4714238c007c:2026-12-18';

describe('postPath', () => {
  it('turns the post key into one path segment', () => {
    assert.equal(postPath(KEY), '/post/45a865e4-3bae-404b-968d-9a50cad3a232_339b9522-d401-4c68-8567-4714238c007c_2026-12-18');
  });
});

describe('postKeyFromSegment', () => {
  it('reads the key back from a link', () => {
    assert.equal(postKeyFromSegment(postPath(KEY).slice('/post/'.length)), KEY);
  });

  it('accepts upper case and colons', () => {
    assert.equal(postKeyFromSegment(KEY.toUpperCase()), KEY);
  });

  it('rejects malformed links', () => {
    assert.equal(postKeyFromSegment(undefined), null);
    assert.equal(postKeyFromSegment(''), null);
    assert.equal(postKeyFromSegment('hello'), null);
    assert.equal(postKeyFromSegment(`${KEY}_extra`), null);
    assert.equal(postKeyFromSegment('45a865e4-3bae-404b-968d-9a50cad3a232_2026-12-18'), null);
  });
});
