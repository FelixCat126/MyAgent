// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TaskLedger } from './taskStore';
import { emitAgentEvent, registerAgentEventHandler } from './eventBus';
import type { AgentEvent } from '../../src/features/runtime/events';

let fixture = '';
let unregister: (() => void) | undefined;
beforeEach(async () => { fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-event-bus-')); });
afterEach(async () => { unregister?.(); unregister = undefined; await fs.rm(fixture, { recursive: true, force: true }); });

describe('runtime agent event bus', () => {
  it('emits durable task completion with a stable task fingerprint', async () => {
    const listener = vi.fn();
    unregister = registerAgentEventHandler(listener);
    const ledger = new TaskLedger(path.join(fixture, 'state.json'));
    await ledger.load();
    const task = await ledger.create({ title: '研究完成', kind: 'research' });
    await ledger.start(task.id);
    await ledger.finish(task.id, { ok: true });
    expect(listener).toHaveBeenCalledWith({ type: 'task-completed', taskKind: 'research', text: '研究完成', fingerprint: task.id });
  });

  it('supports knowledge, web and manual event payloads', () => {
    const events: AgentEvent[] = [];
    unregister = registerAgentEventHandler((event) => events.push(event));
    emitAgentEvent({ type: 'knowledge-updated', root: '/tmp/knowledge', fingerprint: 'index-2' });
    emitAgentEvent({ type: 'web-changed', path: 'https://example.test', fingerprint: 'hash-2' });
    emitAgentEvent({ type: 'manual', text: 'test' });
    expect(events.map((event) => event.type)).toEqual(['knowledge-updated', 'web-changed', 'manual']);
  });
});
