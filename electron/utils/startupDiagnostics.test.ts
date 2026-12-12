// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildStartupHealthSnapshot } from './startupDiagnostics';

describe('startupDiagnostics', () => {
  it('reports healthy snapshot for 1.5.0 with 4 bundled packs', () => {
    const snap = buildStartupHealthSnapshot({
      appVersion: '1.5.0',
      bundledPackCount: 4,
      memoryUsage: { rss: 220 * 1024 * 1024, heapUsed: 95 * 1024 * 1024 },
      uptimeSeconds: 1.24,
    });
    expect(snap.appVersion).toBe('1.5.0');
    expect(snap.bundledPackCount).toBe(4);
    expect(snap.rssMb).toBe(220);
    expect(snap.healthy).toBe(true);
  });
});
