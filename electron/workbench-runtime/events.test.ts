// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { TaskLedger } from './taskStore';
import { RuntimeEventEngine } from './events';
import type { EventRule } from '../../src/features/runtime/events';

const baseRule = (patch: Partial<EventRule> = {}): EventRule => ({
  id: 'rule-1', name: 'rule', trigger: 'file-added', root: '', cooldownMinutes: 0, maxRunsPerDay: 3, approval: 'never', enabled: true,
  action: { kind: 'create-task', title: '后续', prompt: '处理新文件', taskKind: 'agent' },
  ...patch,
});

let fixture = '';
let root = '';
let ledger: TaskLedger;
let engine: RuntimeEventEngine;
let dispatch: ReturnType<typeof vi.fn>;
let notify: ReturnType<typeof vi.fn>;
let changed: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-events-'));
  root = path.join(fixture, 'root');
  await fs.mkdir(root);
  ledger = new TaskLedger(path.join(fixture, 'state.json'));
  await ledger.load();
  dispatch = vi.fn(); notify = vi.fn(); changed = vi.fn();
  engine = new RuntimeEventEngine(ledger, dispatch, notify, changed, { pollIntervalMs: 250 });
});
afterEach(async () => { await engine.stop(); await fs.rm(fixture, { recursive: true, force: true }); });

describe('runtime event engine', () => {
  it('deduplicates repeated events and preserves approval state', async () => {
    const rule = await engine.saveRule(baseRule({ root, approval: 'always' }));
    const event = { type: 'file-added' as const, path: path.join(root, 'a.md'), root, text: '质量' };
    await engine.emit(event);
    await engine.emit(event);
    const tasks = ledger.state.tasks.filter((task) => task.kind === 'event-action');
    expect(tasks).toHaveLength(1);
    expect(tasks[0].status).toBe('awaiting_action');
    expect(ledger.state.eventLogs?.some((log) => log.status === 'deduped')).toBe(true);
    await ledger.start(tasks[0].id, true);
    await engine.executeActionTask(tasks[0]);
    expect(tasks[0].status).toBe('completed');
    expect(dispatch).toHaveBeenCalledOnce();
    const child = ledger.state.tasks.find((task) => task.parentTaskId === tasks[0].id);
    expect(child).toMatchObject({ kind: 'agent', status: 'running' });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: child?.id, status: 'running' }));
    expect(rule.id).toBe('rule-1');
  });

  it('allows a genuinely new file version while deduplicating the same fingerprint', async () => {
    await engine.saveRule(baseRule({ root, trigger: 'file-changed' }));
    const event = { type: 'file-changed' as const, path: path.join(root, 'a.md'), root, text: '第一版', fingerprint: 'v1' };
    await engine.emit(event);
    await engine.emit(event);
    await engine.emit({ ...event, text: '第二版', fingerprint: 'v2' });
    expect(ledger.state.tasks.filter((task) => task.kind === 'event-action')).toHaveLength(2);
    expect(ledger.state.tasks.filter((task) => task.kind === 'agent')).toHaveLength(2);
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('creates an evidence-only research child only for a changed web fingerprint', async () => {
    await engine.saveRule(baseRule({
      trigger: 'web-changed', root: '', workspaceId: 'matter-a',
      action: { kind: 'create-task', title: '持续研究', prompt: '跟踪公告实质变化', taskKind: 'research', maxPages: 2 },
    }));
    const event = { type: 'web-changed' as const, path: 'https://example.test/notice', text: '公告正文已变化', fingerprint: 'content-v2' };
    await engine.emit(event);
    await engine.emit(event);
    const children = ledger.state.tasks.filter((task) => task.kind === 'research');
    expect(children).toHaveLength(1);
    expect(children[0].workspaceId).toBe('matter-a');
    expect(children[0].checkpoint).toMatchObject({ version: 1, request: { goal: '跟踪公告实质变化', seedUrls: ['https://example.test/notice'], maxPages: 2 } });
    expect(children[0].checkpoint?.request).not.toHaveProperty('model');
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: children[0].id, status: 'running' }));
  });

  it('keeps a shared directory watcher when another rule is disabled', async () => {
    const first = await engine.saveRule(baseRule({ root }));
    await engine.saveRule(baseRule({ id: 'rule-2', root }));
    await engine.saveRule({ ...first, enabled: false });
    await fs.writeFile(path.join(root, 'shared.md'), 'new evidence');
    await vi.waitFor(() => {
      expect(ledger.state.eventLogs?.some((log) => log.ruleId === 'rule-2' && log.status === 'started')).toBe(true);
    }, { timeout: 5_000, interval: 100 });
    expect(ledger.state.eventLogs?.some((log) => log.ruleId === 'rule-1' && log.status === 'matched')).toBe(false);
  });

  it('captures a real new file and does not run during quiet hours', async () => {
    const currentHour = new Date().getHours();
    const quietRule = await engine.saveRule(baseRule({ root, quietStartHour: currentHour, quietEndHour: (currentHour + 1) % 24 }));
    await engine.start();
    await fs.writeFile(path.join(root, 'new.md'), 'new evidence');
    await vi.waitFor(() => {
      expect(ledger.state.eventLogs?.some((log) => log.status === 'deduped' && log.message === 'quiet-hours')).toBe(true);
    }, { timeout: 5_000, interval: 100 });
    expect(quietRule.trigger).toBe('file-added');
    expect(dispatch).not.toHaveBeenCalled();
  });
});
