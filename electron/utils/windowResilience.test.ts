// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanupOrphanedTempFilesSync } from './diskSpaceGuard';
import { RendererCrashRecoveryPolicy } from './windowResilience';

describe('R1-R2: windowResilience & diskSpaceGuard', () => {
  it('recovers up to 3 renderer crashes in 60s, ignores clean-exit, and opens circuit on crash loop', () => {
    const policy = new RendererCrashRecoveryPolicy({ maxRecoveries: 3, windowMs: 60_000 });
    expect(policy.evaluate('clean-exit', 1000).shouldRecover).toBe(false);
    expect(policy.evaluate('crashed', 1000).shouldRecover).toBe(true);
    expect(policy.evaluate('oom', 2000).shouldRecover).toBe(true);
    expect(policy.evaluate('killed', 3000).shouldRecover).toBe(true);
    const loop = policy.evaluate('crashed', 4000);
    expect(loop.shouldRecover).toBe(false);
    expect(loop.reason).toBe('circuit-open');
    // After sliding window expires, recovery re-enables
    expect(policy.evaluate('crashed', 70_000).shouldRecover).toBe(true);
  });

  it('cleans only stale orphaned .pending/.recovering files and preserves fresh or normal files', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'myagent-tmpclean-'));
    try {
      const oldPending = path.join(tmp, 'a.json.pending');
      const freshPending = path.join(tmp, 'b.json.pending');
      const normalJson = path.join(tmp, 'c.json');
      fs.writeFileSync(oldPending, 'x');
      fs.writeFileSync(freshPending, 'y');
      fs.writeFileSync(normalJson, '{}');
      const oldTime = new Date(Date.now() - 10 * 60 * 1000);
      fs.utimesSync(oldPending, oldTime, oldTime);

      const removed = cleanupOrphanedTempFilesSync(tmp, { minAgeMs: 60_000 });
      expect(removed).toEqual(['a.json.pending']);
      expect(fs.existsSync(oldPending)).toBe(false);
      expect(fs.existsSync(freshPending)).toBe(true);
      expect(fs.existsSync(normalJson)).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
