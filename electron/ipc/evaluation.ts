import { randomUUID } from 'node:crypto';
import { ipcMain } from 'electron';
import type { Message, ModelConfig } from '../../src/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import type { EvaluationCase, EvaluationCaseResult, EvaluationCandidateResult, EvaluationRunResult } from '../../src/features/evaluation/types';
import type { EvaluationSuiteKind } from '../../src/features/evaluation/suites';
import { aggregateEvaluationCandidate, evaluateAnswer } from '../../src/features/evaluation/types';
import { executeModelRequest } from './modelExecution';
import { callModelRequest } from './model';
import { estimateTextCost } from '../../src/features/routing/usageMetrics';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';

interface EvaluationCheckpoint {
  version: 1;
  cases: EvaluationCase[];
  models: ModelConfig[];
  suiteKind?: EvaluationSuiteKind;
  results: Record<string, EvaluationCaseResult[]>;
  currentModelIndex: number;
  metrics: EvaluationCandidateResult[];
  submissionState: 'not-submitted' | 'submitting' | 'unknown' | 'completed';
}

const controllers = new Map<string, AbortController>();

async function executeEvaluationTask(task: RuntimeTask): Promise<void> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as EvaluationCheckpoint;
  if (!checkpoint || checkpoint.version !== 1 || !Array.isArray(checkpoint.cases) || !Array.isArray(checkpoint.models)) throw new Error('评测检查点不完整');
  if (controllers.has(task.id)) throw new Error('评测任务正在运行');
  const controller = new AbortController();
  controllers.set(task.id, controller);
  const checkRunning = () => {
    if (controller.signal.aborted || ledger.task(task.id).status === 'cancelled') {
      controller.abort(new Error('评测已取消'));
      throw controller.signal.reason instanceof Error ? controller.signal.reason : new Error('评测已取消');
    }
  };
  try {
    while (checkpoint.currentModelIndex < checkpoint.models.length) {
      const model = checkpoint.models[checkpoint.currentModelIndex];
      const results = checkpoint.results[model.id] ?? [];
      checkpoint.results[model.id] = results;
      for (const testCase of checkpoint.cases) {
        checkRunning();
        if (results.some((result) => result.caseId === testCase.id)) continue;
        const startedAt = Date.now();
        checkpoint.submissionState = 'submitting';
        await ledger.checkpoint(task.id, { ...checkpoint });
        try {
          const messages: Message[] = [{ id: `${task.id}-${model.id}-${testCase.id}`, role: 'user', content: testCase.prompt, timestamp: startedAt, model: '' }];
          const response = await executeModelRequest(callModelRequest, messages, model, { requestId: `${task.id}:${model.id}:${testCase.id}`, taskId: task.id, kind: 'agent' });
          const estimate = estimateTextCost(response.usage, model.pricing);
          const verdict = evaluateAnswer(response.content, testCase.expected);
          results.push({
            caseId: testCase.id,
            status: verdict.pass ? 'pass' : 'fail',
            content: response.content,
            elapsedMs: Date.now() - startedAt,
            usage: response.usage,
            estimatedCost: estimate?.cost,
            currency: estimate?.currency,
            ...(verdict.failureKind ? { failureKind: verdict.failureKind } : {}),
          });
        } catch (error) {
          results.push({ caseId: testCase.id, status: 'error', content: '', error: error instanceof Error ? error.message : String(error), elapsedMs: Date.now() - startedAt, failureKind: 'error' });
        }
        await ledger.step({ taskId: task.id, key: `${model.id}:${testCase.id}`, title: `${model.name} / ${testCase.id}`, status: 'completed' });
        await ledger.checkpoint(task.id, { ...checkpoint });
      }
      checkpoint.currentModelIndex += 1;
      checkpoint.submissionState = 'completed';
      await ledger.checkpoint(task.id, { ...checkpoint });
    }
    checkpoint.metrics = checkpoint.models.map((model) => aggregateEvaluationCandidate(model, checkpoint.results[model.id] ?? []));
    const result: EvaluationRunResult = { id: task.id, createdAt: task.createdAt, suiteKind: checkpoint.suiteKind, cases: checkpoint.cases, candidates: checkpoint.metrics };
    await ledger.finish(task.id, result);
    notifyRuntimeChanged();
  } catch (error) {
    if (checkpoint.submissionState === 'submitting') checkpoint.submissionState = 'unknown';
    if (!controller.signal.aborted) await ledger.checkpoint(task.id, { ...checkpoint }).catch(() => undefined);
    if (controller.signal.aborted) await ledger.cancel(task.id);
    else await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    notifyRuntimeChanged();
    throw error;
  } finally {
    controllers.delete(task.id);
  }
}

registerRuntimeTaskExecutor('evaluation', async (task) => { await executeEvaluationTask(task); });
registerRuntimeTaskCanceller('evaluation', (task) => { controllers.get(task.id)?.abort(new Error('评测已取消')); });

ipcMain.handle('evaluation:run', async (_event, arg: { cases: EvaluationCase[]; models: ModelConfig[]; suiteKind?: EvaluationSuiteKind; parentTaskId?: string }) => {
  if (!Array.isArray(arg?.cases) || !arg.cases.length || arg.cases.length > 50) throw new Error('评测需要 1–50 个用例');
  if (!Array.isArray(arg.models) || !arg.models.length || arg.models.length > 4) throw new Error('请选择 1–4 个候选模型');
  const ids = new Set(arg.cases.map((item) => item.id));
  if (ids.size !== arg.cases.length || arg.cases.some((item) => !item.prompt?.trim() || !item.kind)) throw new Error('评测用例 ID 或内容无效');
  const checkpoint: EvaluationCheckpoint = { version: 1, cases: arg.cases, models: arg.models, suiteKind: arg.suiteKind, results: {}, currentModelIndex: 0, metrics: [], submissionState: 'not-submitted' };
  const ledger = await getRuntimeLedger();
  const task = await ledger.create({ title: `模型评测 · ${arg.cases.length} 个用例`, kind: 'evaluation', parentTaskId: arg.parentTaskId, checkpoint: { ...checkpoint }, idempotencyKey: randomUUID() });
  await ledger.start(task.id);
  notifyRuntimeChanged();
  void executeEvaluationTask(task).catch(() => undefined);
  return { ok: true as const, taskId: task.id };
});
