import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { RuntimeTask } from '../../src/features/runtime/api';
import { canStartRule, eventDedupKey, eventMatchesRule, type AgentEvent, type EventLog, type EventRule } from '../../src/features/runtime/events';
import type { TaskLedger } from './taskStore';
import { createResearchCheckpoint } from '../../src/features/research/plan';

interface DirectorySnapshot { path: string; mtimeMs: number; size: number }
type DirectoryState = Map<string, DirectorySnapshot>;

async function scanDirectory(root: string): Promise<DirectoryState> {
  const output: DirectoryState = new Map();
  let count = 0;
  const walk = async (directory: string) => {
    if (count >= 5000) return;
    const entries = await fsp.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(target);
      else if (entry.isFile()) {
        const stat = await fsp.stat(target);
        output.set(target, { path: target, mtimeMs: stat.mtimeMs, size: stat.size });
        count += 1;
        if (count >= 5000) break;
      }
    }
  };
  await walk(root);
  return output;
}

export function normalizeEventRule(value: EventRule): EventRule {
  if (!value.name?.trim()) throw new Error('规则名称不能为空');
  if (!['file-added', 'file-changed', 'task-completed', 'knowledge-updated', 'web-changed', 'manual'].includes(value.trigger)) throw new Error('事件类型无效');
  if (['file-added', 'file-changed'].includes(value.trigger) && !value.root?.trim()) throw new Error('文件事件需要授权目录');
  if (!Number.isFinite(value.cooldownMinutes) || value.cooldownMinutes < 0) throw new Error('冷却时间无效');
  if (!Number.isInteger(value.maxRunsPerDay) || value.maxRunsPerDay < 1 || value.maxRunsPerDay > 100) throw new Error('每日次数上限无效');
  if (value.quietStartHour !== undefined && (value.quietStartHour < 0 || value.quietStartHour > 23)) throw new Error('静默开始时间无效');
  if (value.quietEndHour !== undefined && (value.quietEndHour < 0 || value.quietEndHour > 23)) throw new Error('静默结束时间无效');
  if (!['always', 'never', 'write-only'].includes(value.approval)) throw new Error('审批方式无效');
  if (!value.action || !['notify', 'create-task'].includes(value.action.kind)) throw new Error('事件动作类型无效');
  if (value.action.taskKind && !['agent', 'reminder', 'research'].includes(value.action.taskKind)) throw new Error('后续任务类型无效');
  if (value.action.maxPages !== undefined && (!Number.isInteger(value.action.maxPages) || value.action.maxPages < 1 || value.action.maxPages > 6)) throw new Error('事件研究页数必须为 1–6');
  if (!value.action?.title?.trim() || !value.action.prompt?.trim()) throw new Error('事件动作内容不能为空');
  return { ...value, id: value.id || randomUUID(), cooldownMinutes: Math.max(0, value.cooldownMinutes), maxRunsPerDay: value.maxRunsPerDay };
}

const DEFAULT_POLL_INTERVAL_MS = 10_000;

export class RuntimeEventEngine {
  private readonly watchers = new Map<string, fs.FSWatcher>();
  private readonly snapshots = new Map<string, DirectoryState>();
  private readonly debounce = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly pollTimers = new Map<string, ReturnType<typeof setInterval>>();
  private readonly refreshingRoots = new Set<string>();
  private readonly pendingRefreshes = new Set<Promise<void>>();
  private readonly pollIntervalMs: number;

  constructor(
    private readonly ledger: TaskLedger,
    private readonly dispatch: (task: RuntimeTask) => void,
    private readonly notify: (title: string, body: string) => void,
    private readonly changed: () => void,
    options: { pollIntervalMs?: number } = {},
  ) {
    this.pollIntervalMs = options.pollIntervalMs && options.pollIntervalMs > 0 ? options.pollIntervalMs : DEFAULT_POLL_INTERVAL_MS;
  }

  async start(): Promise<void> {
    await this.syncWatchers();
  }

  private async syncWatchers(): Promise<void> {
    const roots = new Set((this.ledger.state.eventRules ?? []).filter((rule) => rule.enabled && ['file-added', 'file-changed'].includes(rule.trigger) && rule.root).map((rule) => rule.root!));
    for (const [root, watcher] of this.watchers) {
      if (roots.has(root)) continue;
      watcher.close();
      this.watchers.delete(root);
      this.snapshots.delete(root);
    }
    for (const root of roots) if (!this.watchers.has(root)) await this.upsertWatcher(root);
  }

  async stop(): Promise<void> {
    for (const watcher of this.watchers.values()) watcher.close();
    this.watchers.clear();
    for (const timer of this.debounce.values()) clearTimeout(timer);
    this.debounce.clear();
    for (const timer of this.pollTimers.values()) clearInterval(timer);
    this.pollTimers.clear();
    await Promise.allSettled([...this.pendingRefreshes]);
  }

  private async upsertWatcher(root: string): Promise<void> {
    this.snapshots.set(root, await scanDirectory(root));
    const watcher = fs.watch(root, { persistent: false, recursive: process.platform === 'darwin' || process.platform === 'win32' }, () => {
      const previous = this.debounce.get(root);
      if (previous) clearTimeout(previous);
      this.debounce.set(root, setTimeout(() => {
        const pending = this.refreshDirectory(root);
        this.pendingRefreshes.add(pending);
        void pending.finally(() => { this.pendingRefreshes.delete(pending); });
      }, 300));
    });
    this.watchers.set(root, watcher);
    // fs.watch is silently unreliable on modern macOS (recursive kqueue regression) and
    // misses subdirectories on Linux, so a periodic rescan stays the guaranteed path.
    const pollTimer = setInterval(() => {
      const pending = this.refreshDirectory(root);
      this.pendingRefreshes.add(pending);
      void pending.finally(() => { this.pendingRefreshes.delete(pending); });
    }, this.pollIntervalMs);
    pollTimer.unref?.();
    this.pollTimers.set(root, pollTimer);
  }

  private async refreshDirectory(root: string): Promise<void> {
    if (this.refreshingRoots.has(root)) return;
    this.refreshingRoots.add(root);
    try {
      const previous = this.snapshots.get(root) ?? new Map();
      const current = await scanDirectory(root);
      for (const [file, info] of current) {
        const before = previous.get(file);
        if (!before) await this.emit({ type: 'file-added', path: file, root, text: await this.eventText(file), fingerprint: `${info.mtimeMs}:${info.size}` });
        else if (before.mtimeMs !== info.mtimeMs || before.size !== info.size) await this.emit({ type: 'file-changed', path: file, root, text: await this.eventText(file), fingerprint: `${info.mtimeMs}:${info.size}` });
      }
      this.snapshots.set(root, current);
    } catch { /* Directory may have been removed; watcher remains until next successful save. */ }
    finally { this.refreshingRoots.delete(root); }
  }

  private async eventText(file: string): Promise<string> {
    try {
      const stat = await fsp.stat(file);
      if (stat.size > 200_000) return path.basename(file);
      return await fsp.readFile(file, 'utf8');
    } catch { return path.basename(file); }
  }

  async saveRule(input: EventRule): Promise<EventRule> {
    const rule = normalizeEventRule(input);
    if (['file-added', 'file-changed'].includes(rule.trigger) && rule.root) {
      rule.root = await fsp.realpath(rule.root);
      if (!(await fsp.stat(rule.root)).isDirectory()) throw new Error('事件监听路径不是目录');
    }
    const rules = this.ledger.state.eventRules ?? [];
    const index = rules.findIndex((item) => item.id === rule.id);
    if (index >= 0) rules[index] = rule;
    else rules.push(rule);
    this.ledger.state.eventRules = rules;
    await this.ledger.save();
    await this.syncWatchers();
    this.changed();
    return rule;
  }

  async deleteRule(id: string): Promise<void> {
    this.ledger.state.eventRules = (this.ledger.state.eventRules ?? []).filter((item) => item.id !== id);
    await this.ledger.save();
    await this.syncWatchers();
    this.changed();
  }

  private log(log: EventLog): void {
    const logs = this.ledger.state.eventLogs ?? [];
    logs.push(log);
    this.ledger.state.eventLogs = logs.slice(-100);
  }

  async emit(event: AgentEvent): Promise<void> {
    if (['file-added', 'file-changed'].includes(event.type) && event.root) {
      const originalRoot = event.root;
      const root = await fsp.realpath(originalRoot).catch(() => path.resolve(originalRoot));
      const relative = event.path ? path.relative(originalRoot, event.path) : '';
      event = { ...event, root, ...(event.path ? { path: path.resolve(root, relative) } : {}) };
    }
    const rules = this.ledger.state.eventRules ?? [];
    this.log({ id: randomUUID(), at: Date.now(), type: event.type, status: 'received' });
    for (const rule of rules) {
      if (!eventMatchesRule(rule, event)) continue;
      this.log({ id: randomUUID(), at: Date.now(), type: event.type, ruleId: rule.id, status: 'matched' });
      const history = (this.ledger.state.eventLogs ?? []).filter((log) => log.ruleId === rule.id);
      const decision = canStartRule(rule, event, history);
      if (!decision.ok) {
        this.log({ id: randomUUID(), at: Date.now(), type: event.type, ruleId: rule.id, status: 'deduped', message: decision.reason });
        continue;
      }
      const key = eventDedupKey(rule, event);
      const needsApproval = rule.approval === 'always' || (rule.approval === 'write-only' && rule.action.kind === 'create-task');
      let task: RuntimeTask | undefined;
      try {
        task = await this.ledger.create({
          title: rule.action.title,
          kind: 'event-action',
          workspaceId: rule.workspaceId,
          prompt: rule.action.prompt,
          checkpoint: { action: rule.action, event, ruleId: rule.id, dedupKey: key },
          idempotencyKey: `event:${key}`,
        });
        this.log({ id: randomUUID(), at: Date.now(), type: event.type, ruleId: rule.id, status: needsApproval ? 'approval' : 'started', message: key });
        await this.ledger.start(task.id);
        if (needsApproval) await this.ledger.awaitAction(task.id);
        else await this.executeActionTask(task);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (task && ['running', 'awaiting_action'].includes(task.status)) await this.ledger.finish(task.id, undefined, message);
        this.log({ id: randomUUID(), at: Date.now(), type: event.type, ruleId: rule.id, status: 'error', message });
      }
    }
    await this.ledger.save();
    this.changed();
  }

  async executeActionTask(task: RuntimeTask): Promise<void> {
    const checkpoint = task.checkpoint as { action?: EventRule['action']; event?: AgentEvent };
    const action = checkpoint?.action;
    if (!action) throw new Error('事件动作检查点不完整');
    let childTaskId: string | undefined;
    if (action.kind === 'create-task') {
      const kind = action.taskKind ?? 'agent';
      const childCheckpoint = kind === 'research'
        ? { ...createResearchCheckpoint({
            goal: action.prompt,
            seedUrls: checkpoint.event?.path && /^https?:\/\//i.test(checkpoint.event.path) ? [checkpoint.event.path] : [],
            maxPages: action.maxPages ?? 3,
            workspaceId: task.workspaceId,
            search: { provider: 'duckduckgo' },
          }), eventTaskId: task.id }
        : { eventTaskId: task.id };
      const child = await this.ledger.create({
        title: action.title, kind, prompt: action.prompt, parentTaskId: task.id,
        checkpoint: childCheckpoint, idempotencyKey: `event-follow-up:${task.id}`,
      });
      childTaskId = child.id;
      if (child.status === 'queued') await this.ledger.start(child.id);
      const current = this.ledger.task(child.id);
      if (kind === 'reminder') {
        if (current.status === 'running') {
          await this.ledger.finish(current.id, { message: action.prompt });
          this.notify(action.title, action.prompt);
        }
      } else if (current.status === 'running') this.dispatch(current);
      else if (!['completed'].includes(current.status)) throw new Error(`后续任务已存在，当前状态为 ${current.status}，请在任务中心单独处理`);
    } else {
      this.notify(action.title, action.prompt);
    }
    await this.ledger.finish(task.id, { message: action.kind === 'create-task' ? '已创建后续任务' : '已发送通知', ...(childTaskId ? { childTaskId } : {}) });
    this.changed();
  }
}
