import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { app } from 'electron';
import type { ModelConfig, ModelExecutionRecord, ModelExecutionStatus } from '../../src/types';
import { estimateTextCost, normalizeTokenUsage } from '../../src/features/routing/usageMetrics';

type ExecutionInput = {
  requestId?: string;
  taskId?: string;
  parentTaskId?: string;
  kind?: ModelExecutionRecord['kind'];
  rolePackId?: string;
  budget?: { monthly: number; hard: boolean; currency: string };
};

const MAX_RECORDS = 2000;
const records = new Map<string, ModelExecutionRecord>();
const prices = new Map<string, ModelConfig['pricing']>();
const budgets = new Map<string, ExecutionInput['budget']>();
let loaded = false;
let loadPromise: Promise<void> | null = null;
let writeChain: Promise<void> = Promise.resolve();

function ledgerPath(): string {
  return path.join(app.getPath('userData'), 'model-execution-ledger.json');
}

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const raw = await fs.readFile(ledgerPath(), 'utf8');
      const parsed = JSON.parse(raw) as { records?: ModelExecutionRecord[] };
      for (const record of parsed.records ?? []) {
        if (record && typeof record.id === 'string' && typeof record.modelId === 'string') {
          records.set(record.id, record.status === 'running' ? { ...record, status: 'unknown', endedAt: record.endedAt ?? Date.now(), errorKind: 'interrupted' } : record);
        }
      }
    } catch { /* First run or an unreadable ledger must not block model calls. */ }
    loaded = true;
  })();
  return loadPromise;
}

function persist(): Promise<void> {
  writeChain = writeChain.then(async () => {
    const file = ledgerPath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${randomUUID()}.tmp`;
    const payload = JSON.stringify({ version: 1, records: [...records.values()].slice(-MAX_RECORDS) }, null, 2);
    try {
      await fs.writeFile(tmp, payload, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmp, file);
    } finally {
      await fs.unlink(tmp).catch(() => {});
    }
  }).catch(() => {});
  return writeChain;
}

function monthStart(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

function currentSpend(modelId: string, currency: string, now: number): number {
  const start = monthStart(now);
  let total = 0;
  for (const record of records.values()) {
    if (record.modelId !== modelId || record.currency !== currency || (record.endedAt ?? record.startedAt) < start) continue;
    if (typeof record.estimatedCost === 'number') total += record.estimatedCost;
    if (record.status === 'running' && typeof record.reservedCost === 'number') total += record.reservedCost;
  }
  return total;
}

function reservationFor(config: ModelConfig): number {
  const pricing = config.pricing;
  if (!pricing) return 0;
  const output = pricing.outputPerMillion && config.maxTokens > 0 ? (pricing.outputPerMillion * config.maxTokens) / 1_000_000 : 0;
  return (pricing.perRequest ?? 0) + output;
}

async function assertBudget(config: ModelConfig, budget: ExecutionInput['budget'], reservedCost: number): Promise<void> {
  if (!budget || budget.monthly <= 0) return;
  if (budget.hard && !config.isLocal && !config.pricing) {
    const error = new Error('硬预算要求先配置模型价格，未定价的远端服务不能按零成本处理。') as Error & { code?: string };
    error.code = 'BUDGET_PRICE_REQUIRED';
    throw error;
  }
  const spent = currentSpend(config.id, budget.currency, Date.now());
  if (budget.hard && (spent >= budget.monthly || spent + reservedCost > budget.monthly)) {
    const error = new Error(`已达到 ${budget.currency} ${budget.monthly.toFixed(2)} 的月度硬预算，本次请求未提交。`) as Error & { code?: string };
    error.code = 'BUDGET_EXCEEDED';
    throw error;
  }
}

export async function beginModelExecution(config: ModelConfig, input: ExecutionInput = {}): Promise<string> {
  await ensureLoaded();
  const reservedCost = reservationFor(config);
  await assertBudget(config, input.budget, reservedCost);
  const id = randomUUID();
  const now = Date.now();
  records.set(id, {
    id,
    requestId: input.requestId ?? id,
    taskId: input.taskId,
    parentTaskId: input.parentTaskId,
    kind: input.kind ?? 'chat',
    ...(input.rolePackId ? { rolePackId: input.rolePackId } : {}),
    modelId: config.id,
    modelName: config.name,
    status: 'running',
    startedAt: now,
    currency: config.pricing?.currency,
    reservedCost,
  });
  prices.set(id, config.pricing);
  budgets.set(id, input.budget);
  if (records.size > MAX_RECORDS) {
    const oldest = records.keys().next().value;
    if (oldest) { records.delete(oldest); prices.delete(oldest); budgets.delete(oldest); }
  }
  await persist();
  return id;
}

export function markModelExecutionFirstContent(id: string): void {
  const record = records.get(id);
  if (record && record.status === 'running' && record.firstContentAt === undefined) record.firstContentAt = Date.now();
}

export async function finishModelExecution(
  id: string,
  outcome: { status: Exclude<ModelExecutionStatus, 'running'>; usage?: unknown; errorKind?: string }
): Promise<void> {
  await ensureLoaded();
  const record = records.get(id);
  if (!record || record.status !== 'running') return;
  const usage = normalizeTokenUsage(outcome.usage);
  const estimate = estimateTextCost(usage, prices.get(id));
  record.status = outcome.status;
  record.endedAt = Date.now();
  record.usage = usage;
  record.estimatedCost = estimate?.cost;
  record.currency = estimate?.currency ?? record.currency;
  record.errorKind = outcome.errorKind;
  record.reservedCost = undefined;
  prices.delete(id);
  budgets.delete(id);
  await persist();
}

export async function listModelExecutions(): Promise<ModelExecutionRecord[]> {
  await ensureLoaded();
  return [...records.values()].sort((a, b) => b.startedAt - a.startedAt);
}

export async function clearModelExecutions(): Promise<void> {
  await ensureLoaded();
  for (const [id, record] of records) {
    if (record.status === 'running') continue;
    records.delete(id);
    prices.delete(id);
    budgets.delete(id);
  }
  await persist();
}

export function executionErrorKind(error: unknown): string {
  const value = error as { code?: unknown; response?: { status?: unknown }; name?: unknown };
  if (typeof value?.code === 'string') return value.code;
  if (typeof value?.response?.status === 'number') return `HTTP_${value.response.status}`;
  return typeof value?.name === 'string' ? value.name : 'Error';
}
