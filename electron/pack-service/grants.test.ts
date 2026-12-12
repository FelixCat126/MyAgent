// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { FileCapabilityGrantStore } from './grants';

describe('persistent professional capability grants', () => {
  it('restores the exact pack release grant without rebinding its id', async () => {
    const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-grants-'));
    try {
      const file = path.join(fixture, 'grants.json');
      const grant = {
        id: 'grant-finance-v1', packId: 'finance-cn', releaseDigest: 'c'.repeat(64), capabilityId: 'source.read',
        createdAt: 1, sourcePaths: [path.join(fixture, 'source.xlsx')],
      };
      await new FileCapabilityGrantStore(file).grant(grant);
      const restored = new FileCapabilityGrantStore(file);
      expect(await restored.findGrant('finance-cn', grant.releaseDigest, 'source.read')).toEqual(grant);
      expect(await restored.findGrant('finance-cn', 'd'.repeat(64), 'source.read')).toBeUndefined();
      await expect(restored.grant({ ...grant, releaseDigest: 'd'.repeat(64) })).rejects.toThrow('不能重新绑定');
      await restored.revoke(grant.id);
      expect(await new FileCapabilityGrantStore(file).findGrant('finance-cn', grant.releaseDigest, 'source.read')).toBeUndefined();
    } finally {
      await fs.rm(fixture, { recursive: true, force: true });
    }
  });
  it('retains independent grants for the same capability and requires an explicit selection when ambiguous', async () => {
    const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-pack-grants-multi-'));
    try {
      const file = path.join(fixture, 'grants.json');
      const store = new FileCapabilityGrantStore(file);
      const base = { packId: 'finance-cn', releaseDigest: 'c'.repeat(64), capabilityId: 'source.read', outputRoot: fixture };
      await store.grant({ ...base, id: 'grant-A', createdAt: 1, sourcePaths: [path.join(fixture, 'a.xlsx')] });
      await store.grant({ ...base, id: 'grant-B', createdAt: 2, sourcePaths: [path.join(fixture, 'b.xlsx')] });

      const restored = new FileCapabilityGrantStore(file);
      expect((await restored.list()).map((grant) => grant.id)).toEqual(['grant-A', 'grant-B']);
      await expect(restored.findGrant('finance-cn', base.releaseDigest, 'source.read')).rejects.toThrow('显式选择');
      expect((await restored.list()).find((grant) => grant.id === 'grant-A')?.sourcePaths).toEqual([path.join(fixture, 'a.xlsx')]);
    } finally {
      await fs.rm(fixture, { recursive: true, force: true });
    }
  });
});
