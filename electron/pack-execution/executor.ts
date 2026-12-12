import { randomUUID } from 'node:crypto';
import type { JsonObject, RuntimeTask } from '../../src/features/runtime/api';
import type { PackEngineOutput, PackExecutionStep } from '../../src/features/packs/types';
import {
  assertPackExecutionDeclaration,
  assertPackExecutionOrigin,
  hasPersistedDeliveryRejection,
  packExecutionResult,
  packReviewFingerprint,
  parsePackExecutionCheckpoint,
} from './checkpoint';
import { clonePackJson, resolvePackExpression } from './expressions';
import {
  PackExecutionError,
  type ExecutePackDeclarationRequest,
  type PackExecutionCheckpoint,
  type PackExecutionHost,
  type PackReviewConfirmation,
  type PackStepOutput,
} from './types';

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 4_096);
}

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function isEntitlementError(error: unknown): boolean {
  const code = errorCode(error);
  if (code && ['ENTITLEMENT_REQUIRED', 'PAYMENT_REQUIRED', 'INSUFFICIENT_CREDITS', 'BILLING_REQUIRED'].includes(code)) {
    return true;
  }
  if (!error || typeof error !== 'object') return false;
  const status = 'status' in error ? (error as { status?: unknown }).status : undefined;
  const statusCode = 'statusCode' in error ? (error as { statusCode?: unknown }).statusCode : undefined;
  return status === 402 || statusCode === 402;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeEngineOutput(value: PackEngineOutput): PackStepOutput {
  if (!isRecord(value) || !Object.prototype.hasOwnProperty.call(value, 'output')) {
    throw new Error('QuickJS executor 未返回有效的 PackEngineOutput');
  }
  if (value.warnings !== undefined && (!Array.isArray(value.warnings) || value.warnings.some((warning) => typeof warning !== 'string'))) {
    throw new Error('QuickJS executor 返回了无效 warnings');
  }
  return {
    output: clonePackJson(value.output),
    ...(Object.prototype.hasOwnProperty.call(value, 'checkpoint') ? { checkpoint: clonePackJson(value.checkpoint) } : {}),
    ...(value.warnings !== undefined ? { warnings: [...value.warnings] } : {}),
  };
}

function engineCheckpoint(checkpoint: PackExecutionCheckpoint): unknown {
  for (let index = checkpoint.completedStepIds.length - 1; index >= 0; index -= 1) {
    const output = checkpoint.stepOutputs[checkpoint.completedStepIds[index]];
    if (output && output.checkpoint !== undefined) return clonePackJson(output.checkpoint);
  }
  return checkpoint.initialEngineCheckpoint === undefined ? undefined : clonePackJson(checkpoint.initialEngineCheckpoint);
}

function engineInput(input: unknown, stepId: string): unknown {
  if (!isRecord(input)) return clonePackJson(input);
  return { ...clonePackJson(input), action: stepId };
}

function stepNeedsReview(step: PackExecutionStep): boolean {
  return step.kind === 'review' || step.requiresReview === true;
}

function operationFor(step: PackExecutionStep, declarationOperation: PackExecutionStep['operation']): NonNullable<PackExecutionStep['operation']> {
  return step.operation ?? declarationOperation ?? 'run';
}

/**
 * A host-injected, sequential professional-pack executor. It has no filesystem,
 * network, Electron IPC, or runtime-registry dependency.
 */
export class PackExecutionExecutor {
  private readonly controllers = new Map<string, AbortController>();
  private readonly runs = new Map<string, Promise<RuntimeTask>>();

  constructor(private readonly host: PackExecutionHost) {}

  execute(request: ExecutePackDeclarationRequest): Promise<RuntimeTask> {
    const executionId = request.task.id;
    const active = this.runs.get(executionId);
    if (active) {
      if (!request.confirmation) return active;
      // A persisted awaiting_action state becomes visible before the previous
      // run's Promise cleanup. Confirmation must continue after that cleanup,
      // not reuse the already-settled run that stopped at the review gate.
      return active.then(() => this.execute(request));
    }

    const controller = new AbortController();
    this.controllers.set(executionId, controller);
    const running = this.run(request, controller);
    this.runs.set(executionId, running);
    const clear = () => {
      if (this.runs.get(executionId) === running) this.runs.delete(executionId);
      if (this.controllers.get(executionId) === controller) this.controllers.delete(executionId);
    };
    void running.then(clear, clear);
    return running;
  }

  confirmReview(
    request: ExecutePackDeclarationRequest,
    confirmation: PackReviewConfirmation,
  ): Promise<RuntimeTask> {
    return this.execute({ ...request, confirmation });
  }

  async cancel(executionId: string): Promise<RuntimeTask> {
    this.controllers.get(executionId)?.abort();
    return this.host.ledger.cancel(executionId);
  }

  private throwIfCancelled(executionId: string, controller: AbortController): void {
    const status = this.host.ledger.task(executionId).status;
    if (controller.signal.aborted || status === 'cancelled') {
      controller.abort();
      throw new PackExecutionError('CANCELLED', '职业包执行已取消');
    }
  }

  private async awaitAction(executionId: string, message?: string): Promise<RuntimeTask> {
    const current = this.host.ledger.task(executionId);
    if (message) current.error = message;
    if (current.status === 'running') await this.host.ledger.awaitAction(executionId);
    return this.host.ledger.task(executionId);
  }

  private async commitStep(
    checkpoint: PackExecutionCheckpoint,
    candidate: PackExecutionCheckpoint,
    step: PackExecutionStep,
    controller: AbortController,
  ): Promise<PackExecutionCheckpoint> {
    this.throwIfCancelled(checkpoint.executionId, controller);
    const persisted = clonePackJson(candidate) as unknown as JsonObject;
    // Checkpoint is the recovery source of truth. Once durable, recovery skips
    // the step; the broker idempotency key covers the pre-checkpoint crash window.
    await this.host.ledger.checkpoint(checkpoint.executionId, persisted);
    await this.host.ledger.step({
      taskId: checkpoint.executionId,
      key: step.id,
      title: step.title,
      status: 'completed',
      result: clonePackJson(candidate.stepOutputs[step.id].output),
    });
    return candidate;
  }

  private async requestReview(
    checkpoint: PackExecutionCheckpoint,
    declaration: ExecutePackDeclarationRequest['declaration'],
    step: PackExecutionStep,
    resolvedInput: unknown,
    stepOutput: PackStepOutput,
    controller: AbortController,
  ): Promise<RuntimeTask> {
    this.throwIfCancelled(checkpoint.executionId, controller);
    const reviewId = this.host.createReviewId?.() ?? randomUUID();
    if (!reviewId || reviewId.length > 128) throw new Error('宿主生成了无效 reviewId');
    const candidate = clonePackJson(checkpoint);
    candidate.pendingReview = {
      reviewId,
      stepId: step.id,
      fingerprint: packReviewFingerprint({ checkpoint, declaration, step, resolvedInput, stepOutput }),
      stepOutput: clonePackJson(stepOutput),
    };
    await this.host.ledger.checkpoint(checkpoint.executionId, clonePackJson(candidate) as unknown as JsonObject);
    await this.host.ledger.step({
      taskId: checkpoint.executionId,
      key: step.id,
      title: step.title,
      status: 'running',
      result: {
        reviewRequired: true,
        reviewId: candidate.pendingReview.reviewId,
        stepId: step.id,
        fingerprint: candidate.pendingReview.fingerprint,
      },
    });
    await this.host.ledger.awaitAction(checkpoint.executionId);
    return this.host.ledger.task(checkpoint.executionId);
  }

  private async run(
    request: ExecutePackDeclarationRequest,
    controller: AbortController,
  ): Promise<RuntimeTask> {
    const executionId = request.task.id;
    const ledger = this.host.ledger;
    const abortFromRequest = () => controller.abort();
    if (request.signal?.aborted) controller.abort();
    request.signal?.addEventListener('abort', abortFromRequest, { once: true });
    let currentStep: PackExecutionStep | undefined;

    try {
      if (ledger.task(executionId).kind !== 'professional-pack') {
        throw new PackExecutionError('INVALID_DECLARATION', '只有 professional-pack 任务可以交给职业包执行器');
      }
      assertPackExecutionDeclaration(request.manifest, request.declaration);
      const origin = assertPackExecutionOrigin(request.manifest, ledger.task(executionId).origin);
      const input = clonePackJson(request.input);
      if (request.declaration.steps.some((step) => step.kind === 'engine') && typeof request.code !== 'string') {
        throw new PackExecutionError('INVALID_DECLARATION', 'engine 步骤需要宿主提供已验证的 QuickJS 源码');
      }
      let checkpoint = parsePackExecutionCheckpoint(
        ledger.task(executionId).checkpoint,
        executionId,
        origin,
        request.declaration,
      );
      let current = ledger.task(executionId);
      if (current.status === 'completed' || current.status === 'cancelled') return current;
      if (request.declaration.operation === 'deliver' && hasPersistedDeliveryRejection(checkpoint)) {
        if (current.status === 'failed') return current;
        return ledger.failRecovered(executionId, '人工驳回交付，未生成或发布本次交付成果');
      }
      this.throwIfCancelled(executionId, controller);

      if (current.status === 'awaiting_action' && checkpoint.pendingReview && !request.confirmation) return current;
      if (current.status === 'queued') current = await ledger.start(executionId);
      else if (['awaiting_action', 'failed', 'interrupted'].includes(current.status)) {
        current = await ledger.start(executionId, true);
      } else if (current.status !== 'running') throw new Error(`任务状态不能执行：${current.status}`);

      while (checkpoint.completedStepIds.length < request.declaration.steps.length) {
        this.throwIfCancelled(executionId, controller);
        const stepIndex = checkpoint.completedStepIds.length;
        const step = request.declaration.steps[stepIndex];
        currentStep = step;
        const expressionContext = {
          input,
          checkpoint,
          steps: request.declaration.steps,
          currentStepId: step.id,
        };

        if (checkpoint.pendingReview) {
          const pending = checkpoint.pendingReview;
          await ledger.step({
            taskId: executionId,
            key: step.id,
            title: step.title,
            status: 'running',
            result: { reviewRequired: true, reviewId: pending.reviewId, stepId: step.id, fingerprint: pending.fingerprint },
          });
          if (!request.confirmation) return await this.awaitAction(executionId);
          const resolvedInput = resolvePackExpression(step.input, expressionContext);
          const expectedFingerprint = packReviewFingerprint({
            checkpoint,
            declaration: request.declaration,
            step,
            resolvedInput,
            stepOutput: pending.stepOutput,
          });
          if (expectedFingerprint !== pending.fingerprint
            || request.confirmation.reviewId !== pending.reviewId
            || request.confirmation.stepId !== step.id
            || request.confirmation.fingerprint !== pending.fingerprint) {
            throw new PackExecutionError('REVIEW_CONFIRMATION_INVALID', '审核确认必须匹配当前 reviewId、stepId 和 fingerprint');
          }
          this.throwIfCancelled(executionId, controller);
          const candidate = clonePackJson(checkpoint);
          const reviewedOutput = clonePackJson(pending.stepOutput);
          const decision = request.confirmation.decision ?? 'approve';
          if (request.confirmation.decision !== undefined || request.confirmation.reason !== undefined
            || request.confirmation.reviewer !== undefined || request.confirmation.subjectId !== undefined
            || request.confirmation.subjectRevision !== undefined) {
            const existing = isRecord(reviewedOutput.output) ? reviewedOutput.output : {};
            reviewedOutput.output = {
              ...clonePackJson(existing), approved: decision === 'approve', decision,
              ...(request.confirmation.reason !== undefined ? { reason: request.confirmation.reason } : {}),
              ...(request.confirmation.reviewer !== undefined ? { reviewer: request.confirmation.reviewer } : {}),
              ...(request.confirmation.subjectId !== undefined ? { subjectId: request.confirmation.subjectId } : {}),
              ...(request.confirmation.subjectRevision !== undefined ? { subjectRevision: request.confirmation.subjectRevision } : {}),
            };
          }
          candidate.stepOutputs[step.id] = reviewedOutput;
          candidate.completedStepIds.push(step.id);
          candidate.pendingReview = null;
          if (request.declaration.operation === 'deliver' && decision === 'reject') {
            candidate.terminalDeliveryRejection = { reviewId: pending.reviewId, stepId: step.id };
          }
          checkpoint = await this.commitStep(checkpoint, candidate, step, controller);
          if (request.declaration.operation === 'deliver' && decision === 'reject') {
            return ledger.finish(executionId, undefined, '人工驳回交付，未生成或发布本次交付成果');
          }
          continue;
        }

        const resolvedInput = resolvePackExpression(step.input, expressionContext);
        if (step.kind === 'review') {
          return await this.requestReview(checkpoint, request.declaration, step, resolvedInput, {
            output: { approved: true, input: clonePackJson(resolvedInput) },
          }, controller);
        }

        await ledger.step({ taskId: executionId, key: step.id, title: step.title, status: 'running' });
        let stepOutput: PackStepOutput;
        try {
          this.throwIfCancelled(executionId, controller);
          if (step.kind === 'engine') {
            const engineOutput = await this.host.quickJSExecutor({
              code: request.code,
              manifest: clonePackJson(request.manifest),
              invocation: {
                origin: clonePackJson(origin),
                operation: operationFor(step, request.declaration.operation),
                input: engineInput(resolvedInput, step.id),
                checkpoint: engineCheckpoint(checkpoint),
              },
              signal: controller.signal,
            });
            stepOutput = normalizeEngineOutput(engineOutput);
          } else if (step.kind === 'capability') {
            stepOutput = {
              output: clonePackJson(await this.host.capabilityBroker.execute({
                origin: clonePackJson(origin),
                executionId,
                declarationId: request.declaration.id,
                stepId: step.id,
                operation: operationFor(step, request.declaration.operation),
                ...(request.declaration.purpose ? { executionPurpose: request.declaration.purpose } : {}),
                ...(request.declaration.deliveryScope ? { deliveryScope: request.declaration.deliveryScope } : {}),
                call: { capabilityId: step.capabilityId!, apiVersion: '1.0.0', input: clonePackJson(resolvedInput) },
                stepOutputs: clonePackJson({ ...checkpoint.inheritedStepOutputs, ...checkpoint.stepOutputs }),
                ...(checkpoint.initialEngineCheckpoint !== undefined ? { engineCheckpoint: clonePackJson(checkpoint.initialEngineCheckpoint) } : {}),
                idempotencyKey: `professional-pack:${executionId}:${request.declaration.id}:${step.id}`,
                signal: controller.signal,
              })),
            };
          } else {
            throw new PackExecutionError('INVALID_DECLARATION', `未知步骤类型：${String(step.kind)}`);
          }
        } catch (error) {
          this.throwIfCancelled(executionId, controller);
          if (isEntitlementError(error)) {
            await ledger.step({
              taskId: executionId,
              key: step.id,
              title: step.title,
              status: 'running',
              result: { awaitingAction: 'entitlement', code: errorCode(error) ?? 'PAYMENT_REQUIRED' },
            });
            return await this.awaitAction(executionId, errorMessage(error));
          }
          throw error;
        }

        this.throwIfCancelled(executionId, controller);
        if (stepNeedsReview(step)) {
          return await this.requestReview(checkpoint, request.declaration, step, resolvedInput, stepOutput, controller);
        }
        const candidate = clonePackJson(checkpoint);
        candidate.stepOutputs[step.id] = stepOutput;
        candidate.completedStepIds.push(step.id);
        candidate.pendingReview = null;
        checkpoint = await this.commitStep(checkpoint, candidate, step, controller);
      }

      this.throwIfCancelled(executionId, controller);
      return await ledger.finish(executionId, packExecutionResult(checkpoint, request.declaration));
    } catch (error) {
      const cancelled = controller.signal.aborted
        || errorCode(error) === 'ABORTED'
        || (error instanceof PackExecutionError && error.code === 'CANCELLED')
        || ledger.task(executionId).status === 'cancelled';
      if (cancelled) {
        controller.abort();
        if (ledger.task(executionId).status !== 'cancelled') await ledger.cancel(executionId);
        return ledger.task(executionId);
      }

      if (error instanceof PackExecutionError && error.code === 'REVIEW_CONFIRMATION_INVALID') {
        return await this.awaitAction(executionId, errorMessage(error));
      }

      if (currentStep && ledger.task(executionId).status === 'running') {
        await ledger.step({
          taskId: executionId,
          key: currentStep.id,
          title: currentStep.title,
          status: 'failed',
          error: errorMessage(error),
        }).catch(() => undefined);
      }
      await ledger.finish(executionId, undefined, errorMessage(error)).catch(() => undefined);
      if (error instanceof PackExecutionError) throw error;
      throw new PackExecutionError('STEP_FAILED', `职业包步骤执行失败：${errorMessage(error)}`, error);
    } finally {
      request.signal?.removeEventListener('abort', abortFromRequest);
    }
  }
}

/** Convenience factory for hosts that prefer a function over constructing the class directly. */
export async function executePackDeclaration(
  host: PackExecutionHost,
  request: ExecutePackDeclarationRequest,
): Promise<RuntimeTask> {
  return new PackExecutionExecutor(host).execute(request);
}
