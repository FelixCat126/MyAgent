// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TaskLedger } from './taskStore';

let fixture = '';
beforeEach(async () => { fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-workspace-ledger-')); });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('workspace-compatible runtime ledger', () => {
  it('inherits workspaceId in child tasks and preserves it after reload', async () => {
    const file = path.join(fixture, 'state.json');
    const ledger = new TaskLedger(file);
    await ledger.load();
    const parent = await ledger.create({ title: '父研究', kind: 'research', workspaceId: 'matter-a' });
    const child = await ledger.create({ title: '子任务', kind: 'agent', parentTaskId: parent.id });
    const legacy = await ledger.create({ title: '旧任务', kind: 'agent' });
    expect(child.workspaceId).toBe('matter-a');
    expect(legacy.workspaceId).toBeUndefined();
    const restored = new TaskLedger(file);
    await restored.load();
    expect(restored.task(child.id).workspaceId).toBe('matter-a');
    expect(restored.task(legacy.id).workspaceId).toBeUndefined();
  });
});
