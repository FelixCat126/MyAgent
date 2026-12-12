import type { JsonObject, RuntimeStep, RuntimeTask, TaskKind } from '../features/runtime/api';

/** Node IPC 测试使用的隔离内存任务账本；不会读取或写入真实 userData。 */
export function createRuntimeLedgerMock() {
  let sequence = 0;
  const tasks = new Map<string, RuntimeTask>();
  const ledger = {
    task(id: string): RuntimeTask {
      const task = tasks.get(id);
      if (!task) throw new Error('任务不存在');
      return task;
    },
    async create(input: { title: string; kind: TaskKind; prompt?: string; checkpoint?: JsonObject; idempotencyKey?: string }): Promise<RuntimeTask> {
      const now = Date.now();
      const task: RuntimeTask = { ...input, id: `test-task-${++sequence}`, status: 'queued', steps: [], createdAt: now, updatedAt: now };
      tasks.set(task.id, task);
      return task;
    },
    async start(id: string): Promise<RuntimeTask> {
      const task = ledger.task(id);
      task.status = 'running';
      task.updatedAt = Date.now();
      return task;
    },
    async checkpoint(id: string, checkpoint: JsonObject): Promise<RuntimeTask> {
      const task = ledger.task(id);
      task.checkpoint = checkpoint;
      task.updatedAt = Date.now();
      return task;
    },
    async step(input: { taskId: string; key: string; title: string; status: RuntimeStep['status']; result?: unknown; error?: string }): Promise<RuntimeTask> {
      const task = ledger.task(input.taskId);
      const previous = task.steps.find((step) => step.key === input.key);
      const step: RuntimeStep = { key: input.key, title: input.title, status: input.status, result: input.result, error: input.error, updatedAt: Date.now() };
      if (previous) Object.assign(previous, step);
      else task.steps.push(step);
      return task;
    },
    async awaitAction(id: string): Promise<RuntimeTask> {
      const task = ledger.task(id);
      task.status = 'awaiting_action';
      task.updatedAt = Date.now();
      return task;
    },
    async finish(id: string, result?: unknown, error?: string): Promise<RuntimeTask> {
      const task = ledger.task(id);
      task.status = error ? 'failed' : 'completed';
      task.result = result;
      task.error = error;
      task.updatedAt = Date.now();
      return task;
    },
    async cancel(id: string): Promise<RuntimeTask> {
      const task = ledger.task(id);
      task.status = 'cancelled';
      task.updatedAt = Date.now();
      return task;
    },
  };
  return {
    ledger,
    tasks,
    runtimeModule: {
      getRuntimeLedger: async () => ledger,
      notifyRuntimeChanged: () => {},
      registerRuntimeTaskExecutor: () => {},
      registerRuntimeTaskCanceller: () => {},
    },
  };
}
