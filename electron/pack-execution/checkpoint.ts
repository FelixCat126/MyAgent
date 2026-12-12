import { createHash } from 'node:crypto';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import type {
  PackExecutionDeclaration,
  PackExecutionStep,
  PackValueExpression,
  ProfessionalPackBundleManifest,
  ProfessionalPackOrigin,
} from '../../src/features/packs/types';
import { professionalPackReleaseDigest } from '../packs/signature';
import { clonePackJson, validatePackExpression } from './expressions';
import {
  PACK_EXECUTION_CHECKPOINT_SCHEMA_VERSION,
  PACK_EXECUTION_RESULT_SCHEMA_VERSION,
  PackExecutionError,
  type PackExecutionCheckpoint,
  type PackExecutionResult,
  type PackStepOutput,
} from './types';

const ID = /^[a-z][a-z0-9._-]{0,63}$/;
const OUTPUT_KEY = /^[A-Za-z_$][A-Za-z0-9._$-]{0,127}$/;
const BLOCKED_OUTPUT_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const OPERATIONS = new Set(['run', 'revise', 'review', 'deliver']);
const ORIGIN_KEYS = ['packId', 'version', 'releaseDigest', 'checkpointVersion'];
const CHECKPOINT_KEYS = ['schemaVersion', 'executionId', 'origin', 'stepOutputs', 'completedStepIds', 'pendingReview', 'initialEngineCheckpoint', 'inheritedStepOutputs', 'terminalDeliveryRejection'];
const STEP_OUTPUT_KEYS = ['output', 'checkpoint', 'warnings'];
const REVIEW_KEYS = ['reviewId', 'stepId', 'fingerprint', 'stepOutput'];
const TERMINAL_REJECTION_KEYS = ['reviewId', 'stepId'];

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], at: string): void {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new PackExecutionError('INVALID_CHECKPOINT', `${at} 含未知字段：${unknown.join(', ')}`);
}

function checkpointError(message: string, cause?: unknown): never {
  throw new PackExecutionError('INVALID_CHECKPOINT', message, cause);
}

function sameOrigin(left: ProfessionalPackOrigin, right: ProfessionalPackOrigin): boolean {
  return left.packId === right.packId
    && left.version === right.version
    && left.releaseDigest === right.releaseDigest
    && left.checkpointVersion === right.checkpointVersion;
}

export function assertPackExecutionOrigin(
  manifest: ProfessionalPackBundleManifest,
  origin: ProfessionalPackOrigin | undefined,
): ProfessionalPackOrigin {
  if (!origin || !isRecord(origin)) throw new PackExecutionError('INVALID_ORIGIN', '职业包任务缺少来源');
  exactOriginKeys(origin);
  if (!Number.isSafeInteger(origin.checkpointVersion) || origin.checkpointVersion < 1) {
    throw new PackExecutionError('INVALID_ORIGIN', '职业包来源检查点版本无效');
  }
  const expectedDigest = professionalPackReleaseDigest(manifest);
  if (origin.packId !== manifest.packId || origin.version !== manifest.version || origin.releaseDigest !== expectedDigest) {
    throw new PackExecutionError('INVALID_ORIGIN', '职业包来源的 packId、version 或 releaseDigest 与已验证清单不匹配');
  }
  return clonePackJson(origin);
}

function exactOriginKeys(origin: ProfessionalPackOrigin): void {
  const value = origin as unknown as Record<string, unknown>;
  const unknown = Object.keys(value).filter((key) => !ORIGIN_KEYS.includes(key));
  if (unknown.length) throw new PackExecutionError('INVALID_ORIGIN', `职业包来源含未知字段：${unknown.join(', ')}`);
}

export function assertPackExecutionDeclaration(
  manifest: ProfessionalPackBundleManifest,
  declaration: PackExecutionDeclaration,
): void {
  if (!isRecord(declaration) || !ID.test(declaration.id) || !OPERATIONS.has(declaration.operation) || !Array.isArray(declaration.steps)) {
    throw new PackExecutionError('INVALID_DECLARATION', '执行声明无效');
  }
  const signed = manifest.executions?.find((candidate) => candidate.id === declaration.id);
  if (!signed || canonicalJson(signed) !== canonicalJson(declaration)) {
    throw new PackExecutionError('INVALID_DECLARATION', '执行声明不属于当前摘要绑定的职业包清单');
  }

  const stepIds = new Set<string>();
  const outputKeys = new Set<string>();
  const capabilities = new Set((manifest.capabilities ?? []).map((capability) => capability.id));
  declaration.steps.forEach((step, index) => {
    if (!isRecord(step) || !ID.test(step.id) || stepIds.has(step.id) || typeof step.title !== 'string' || !step.title.trim()) {
      throw new PackExecutionError('INVALID_DECLARATION', `步骤 ${index} 的 ID、标题无效或重复`);
    }
    if (!OUTPUT_KEY.test(step.outputKey) || BLOCKED_OUTPUT_KEYS.has(step.outputKey) || outputKeys.has(step.outputKey)) {
      throw new PackExecutionError('INVALID_DECLARATION', `步骤 ${step.id} 的 outputKey 无效或重复`);
    }
    if (!['engine', 'capability', 'review'].includes(step.kind)) {
      throw new PackExecutionError('INVALID_DECLARATION', `步骤 ${step.id} 类型无效`);
    }
    if (step.operation !== undefined && !OPERATIONS.has(step.operation)) {
      throw new PackExecutionError('INVALID_DECLARATION', `步骤 ${step.id} 操作无效`);
    }
    if (step.requiresReview !== undefined && typeof step.requiresReview !== 'boolean') {
      throw new PackExecutionError('INVALID_DECLARATION', `步骤 ${step.id} 的 requiresReview 无效`);
    }
    if (step.kind === 'capability' && (!step.capabilityId || !capabilities.has(step.capabilityId))) {
      throw new PackExecutionError('INVALID_CAPABILITY', `步骤 ${step.id} 引用了清单未声明的 capability`);
    }
    if (step.kind !== 'capability' && step.capabilityId !== undefined) {
      throw new PackExecutionError('INVALID_DECLARATION', `非 capability 步骤 ${step.id} 不能声明 capabilityId`);
    }
    try {
      validatePackExpression(step.input);
    } catch (error) {
      throw new PackExecutionError('INVALID_DECLARATION', `步骤 ${step.id} 输入表达式无效`, error);
    }
    if (step.input.kind === 'step') {
      const referenced = declaration.steps.findIndex((candidate) => candidate.id === (step.input as PackValueExpression & { kind: 'step' }).stepId);
      if (referenced < 0 || referenced >= index) {
        throw new PackExecutionError('INVALID_DECLARATION', `步骤 ${step.id} 必须只引用前序步骤`);
      }
    }
    stepIds.add(step.id);
    outputKeys.add(step.outputKey);
  });
}

export function initialPackExecutionCheckpoint(executionId: string, origin: ProfessionalPackOrigin): PackExecutionCheckpoint {
  return {
    schemaVersion: PACK_EXECUTION_CHECKPOINT_SCHEMA_VERSION,
    executionId,
    origin: clonePackJson(origin),
    stepOutputs: {},
    completedStepIds: [],
    pendingReview: null,
  };
}

function parseStepOutput(value: unknown, at: string): PackStepOutput {
  if (!isRecord(value)) checkpointError(`${at} 必须是普通对象`);
  exactKeys(value, STEP_OUTPUT_KEYS, at);
  if (!Object.prototype.hasOwnProperty.call(value, 'output')) checkpointError(`${at}.output 缺失`);
  if (value.warnings !== undefined && (!Array.isArray(value.warnings) || value.warnings.some((warning) => typeof warning !== 'string'))) {
    checkpointError(`${at}.warnings 必须是字符串数组`);
  }
  try {
    return clonePackJson(value) as unknown as PackStepOutput;
  } catch (error) {
    checkpointError(`${at} 不是有界 JSON`, error);
  }
}

export function parsePackExecutionCheckpoint(
  value: unknown,
  executionId: string,
  origin: ProfessionalPackOrigin,
  declaration: PackExecutionDeclaration,
): PackExecutionCheckpoint {
  if (value === undefined || value === null) return initialPackExecutionCheckpoint(executionId, origin);
  if (!isRecord(value)) checkpointError('职业包检查点必须是普通对象');
  exactKeys(value, CHECKPOINT_KEYS, 'checkpoint');
  if (value.schemaVersion !== PACK_EXECUTION_CHECKPOINT_SCHEMA_VERSION || value.executionId !== executionId) {
    checkpointError('职业包检查点 schemaVersion 或 executionId 不匹配');
  }
  if (!isRecord(value.origin)) checkpointError('checkpoint.origin 无效');
  let storedOrigin: ProfessionalPackOrigin;
  try {
    storedOrigin = clonePackJson(value.origin) as unknown as ProfessionalPackOrigin;
    exactOriginKeys(storedOrigin);
  } catch (error) {
    if (error instanceof PackExecutionError && error.code === 'INVALID_ORIGIN') throw error;
    checkpointError('checkpoint.origin 无效', error);
  }
  if (!sameOrigin(storedOrigin, origin)) {
    throw new PackExecutionError('INVALID_ORIGIN', '检查点来源与任务已验证职业包来源不匹配');
  }
  if (!isRecord(value.stepOutputs) || !Array.isArray(value.completedStepIds)
    || value.completedStepIds.some((id) => typeof id !== 'string')) {
    checkpointError('checkpoint.stepOutputs 或 completedStepIds 无效');
  }

  const completedStepIds = clonePackJson(value.completedStepIds);
  const expectedPrefix = declaration.steps.slice(0, completedStepIds.length).map((step) => step.id);
  if (completedStepIds.length > declaration.steps.length
    || completedStepIds.some((id, index) => id !== expectedPrefix[index])) {
    checkpointError('completedStepIds 必须严格按声明顺序组成完成前缀');
  }
  const outputIds = Object.keys(value.stepOutputs);
  if (outputIds.length !== completedStepIds.length || outputIds.some((id) => !completedStepIds.includes(id))) {
    checkpointError('stepOutputs 必须且只能包含已完成步骤');
  }
  const stepOutputs: Record<string, PackStepOutput> = {};
  for (const id of completedStepIds) stepOutputs[id] = parseStepOutput(value.stepOutputs[id], `checkpoint.stepOutputs.${id}`);

  let pendingReview: PackExecutionCheckpoint['pendingReview'] = null;
  if (value.pendingReview !== null) {
    if (!isRecord(value.pendingReview)) checkpointError('checkpoint.pendingReview 必须是对象或 null');
    exactKeys(value.pendingReview, REVIEW_KEYS, 'checkpoint.pendingReview');
    const review = value.pendingReview;
    const nextStep = declaration.steps[completedStepIds.length];
    if (!nextStep || (nextStep.kind !== 'review' && !nextStep.requiresReview) || review.stepId !== nextStep.id) {
      checkpointError('pendingReview 必须绑定当前待执行的审核步骤');
    }
    if (typeof review.reviewId !== 'string' || !review.reviewId || review.reviewId.length > 128
      || typeof review.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(review.fingerprint)) {
      checkpointError('pendingReview 的 reviewId 或 fingerprint 无效');
    }
    pendingReview = {
      reviewId: review.reviewId,
      stepId: nextStep.id,
      fingerprint: review.fingerprint,
      stepOutput: parseStepOutput(review.stepOutput, 'checkpoint.pendingReview.stepOutput'),
    };
  }
  const inheritedStepOutputs: Record<string, PackStepOutput> = {};
  if (value.inheritedStepOutputs !== undefined) {
    if (!isRecord(value.inheritedStepOutputs)) checkpointError('checkpoint.inheritedStepOutputs 无效');
    for (const [id, output] of Object.entries(value.inheritedStepOutputs)) inheritedStepOutputs[id] = parseStepOutput(output, `checkpoint.inheritedStepOutputs.${id}`);
  }

  let terminalDeliveryRejection: PackExecutionCheckpoint['terminalDeliveryRejection'];
  if (value.terminalDeliveryRejection !== undefined) {
    if (declaration.operation !== 'deliver' || value.pendingReview !== null || !isRecord(value.terminalDeliveryRejection)) {
      checkpointError('terminalDeliveryRejection 只能属于已完成的交付驳回');
    }
    exactKeys(value.terminalDeliveryRejection, TERMINAL_REJECTION_KEYS, 'checkpoint.terminalDeliveryRejection');
    const terminal = value.terminalDeliveryRejection;
    const step = declaration.steps.find((candidate) => candidate.id === terminal.stepId);
    const reviewed = typeof terminal.stepId === 'string' ? stepOutputs[terminal.stepId]?.output : undefined;
    if (typeof terminal.reviewId !== 'string' || !terminal.reviewId || terminal.reviewId.length > 128
      || typeof terminal.stepId !== 'string' || !completedStepIds.includes(terminal.stepId)
      || !step || (step.kind !== 'review' && !step.requiresReview)
      || !isRecord(reviewed) || reviewed.approved !== false || reviewed.decision !== 'reject') {
      checkpointError('terminalDeliveryRejection 与已完成的交付复核驳回不一致');
    }
    terminalDeliveryRejection = { reviewId: terminal.reviewId, stepId: terminal.stepId };
  }

  return {
    schemaVersion: PACK_EXECUTION_CHECKPOINT_SCHEMA_VERSION,
    executionId,
    origin: clonePackJson(origin),
    stepOutputs,
    completedStepIds,
    pendingReview,
    ...(value.initialEngineCheckpoint !== undefined ? { initialEngineCheckpoint: clonePackJson(value.initialEngineCheckpoint) } : {}),
    ...(Object.keys(inheritedStepOutputs).length ? { inheritedStepOutputs } : {}),
    ...(terminalDeliveryRejection ? { terminalDeliveryRejection } : {}),
  };
}

/** Includes legacy rejected deliveries that predate the explicit terminal marker. */
export function hasPersistedDeliveryRejection(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (value.terminalDeliveryRejection !== undefined) {
    return isRecord(value.terminalDeliveryRejection)
      && typeof value.terminalDeliveryRejection.reviewId === 'string'
      && typeof value.terminalDeliveryRejection.stepId === 'string';
  }
  if (!isRecord(value.stepOutputs)) return false;
  return Object.values(value.stepOutputs).some((entry) => isRecord(entry)
    && isRecord(entry.output) && entry.output.approved === false && entry.output.decision === 'reject');
}

export function packExecutionResult(
  checkpoint: PackExecutionCheckpoint,
  declaration: PackExecutionDeclaration,
): PackExecutionResult {
  const outputs: Record<string, unknown> = {};
  for (const step of declaration.steps) outputs[step.outputKey] = clonePackJson(checkpoint.stepOutputs[step.id].output);
  return {
    schemaVersion: PACK_EXECUTION_RESULT_SCHEMA_VERSION,
    executionId: checkpoint.executionId,
    origin: clonePackJson(checkpoint.origin),
    outputs,
  };
}

export function packReviewFingerprint(input: {
  checkpoint: PackExecutionCheckpoint;
  declaration: PackExecutionDeclaration;
  step: PackExecutionStep;
  resolvedInput: unknown;
  stepOutput: PackStepOutput;
}): string {
  const material = {
    schema: 'professional-pack-review-v1',
    executionId: input.checkpoint.executionId,
    origin: input.checkpoint.origin,
    declarationId: input.declaration.id,
    stepId: input.step.id,
    resolvedInput: input.resolvedInput,
    stepOutput: input.stepOutput,
  };
  return createHash('sha256').update(canonicalJson(clonePackJson(material)), 'utf8').digest('hex');
}
