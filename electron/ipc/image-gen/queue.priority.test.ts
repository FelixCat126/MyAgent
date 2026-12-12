// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { enqueueSerializedImageGeneration } from './queue';

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => { resolve = r; });
  return { promise, resolve };
}

describe('image generation priority queue', () => {
  it('runs higher priority jobs first without increasing concurrency', async () => {
    const key = `test-${Date.now()}-${Math.random()}`;
    const gate = deferred();
    const calls: string[] = [];
    let active = 0;
    let maxActive = 0;
    const job = (name: string, wait?: Promise<void>) => async () => {
      calls.push(name);
      active += 1;
      maxActive = Math.max(maxActive, active);
      if (wait) await wait;
      active -= 1;
      return name;
    };
    const first = enqueueSerializedImageGeneration(job('first', gate.promise), key);
    const low = enqueueSerializedImageGeneration(job('low'), key, { priority: 0 });
    const high = enqueueSerializedImageGeneration(job('high'), key, { priority: 10 });
    gate.resolve();
    expect(await Promise.all([first, low, high])).toEqual(['first', 'low', 'high']);
    expect(calls).toEqual(['first', 'high', 'low']);
    expect(maxActive).toBe(1);
  });
});
