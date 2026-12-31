import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contentLanguageOf } from './language.ts';

test('German locales get German, all others English', () => {
  for (const l of ['de', 'de-DE', 'de-AT', 'DE-ch']) assert.equal(contentLanguageOf(l), 'de');
  for (const l of ['en-US', 'fr', 'del', '', null, undefined]) assert.equal(contentLanguageOf(l), 'en');
});
