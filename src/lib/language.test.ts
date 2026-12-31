import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contentLanguageOf, parseLanguagePreference } from './language.ts';

test('German locales get German, all others English', () => {
  for (const l of ['de', 'de-DE', 'de-AT', 'DE-ch']) assert.equal(contentLanguageOf(l), 'de');
  for (const l of ['en-US', 'fr', 'del', '', null, undefined]) assert.equal(contentLanguageOf(l), 'en');
});

test('unknown stored preferences fall back to automatic', () => {
  assert.equal(parseLanguagePreference('de'), 'de');
  assert.equal(parseLanguagePreference('en'), 'en');
  for (const raw of ['auto', 'fr', '', null, undefined]) assert.equal(parseLanguagePreference(raw), 'auto');
});
