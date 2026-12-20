/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mapWithConcurrency } from './concurrency.ts';

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('mapWithConcurrency', () => {
  it('never runs more than the limit at once', async () => {
    let active = 0;
    let peak = 0;
    const results = await mapWithConcurrency(Array.from({ length: 25 }, (_, i) => i), 3, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await tick(n % 4);
      active -= 1;
      return n * 2;
    });
    assert.equal(peak, 3);
    assert.deepEqual(
      results.map((r) => (r.status === 'fulfilled' ? r.value : null)),
      Array.from({ length: 25 }, (_, i) => i * 2),
    );
  });

  it('keeps going after a failure and reports it in place', async () => {
    const results = await mapWithConcurrency(['a', 'b', 'c'], 2, async (s) => {
      if (s === 'b') throw new Error('nope');
      return s;
    });
    assert.deepEqual(
      results.map((r) => r.status),
      ['fulfilled', 'rejected', 'fulfilled'],
    );
    assert.equal(results[1]?.status === 'rejected' && (results[1].reason as Error).message, 'nope');
  });

  it('handles an empty list', async () => {
    assert.deepEqual(await mapWithConcurrency([], 3, async () => 1), []);
  });
});
