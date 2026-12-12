import { createHash } from 'node:crypto';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import type {
  PackExecutionDeclaration,
  ProfessionalPackOrigin,
} from '../../src/features/packs/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import type { ProfessionalPackDraftKey } from '../../src/features/packs/api';
import {
  PACK_ENGINE_HOST_LIMITS,
  executePackEngine,
} from '../pack-runtime';
import {
  PackExecutionExecutor,
  clonePackJson,
  hasPersistedDeliveryRejection,
  initialPackExecutionCheckpoint,
  type PackExecutionCheckpoint,
  type PackStepOutput,
} from '../pack-execution';
import {
  ProfessionalPackServiceError,
  isProfessionalPackEntitlementError,
  professionalPackErrorMessage,
} from './errors';
import type {
  ProfessionalPackReviewRequest,
  ProfessionalPackRunRequest,
  ProfessionalPackTaskRegistration,
  ProfessionalPackTaskServiceOptions,
  VerifiedProfessionalPackExecution,
} from './types';

const TASK_METADATA_PREFIX = 'myagent:professional-pack-task:v1:';
const IDEMPOTENCY_PREFIX = 'professional-pack:request:';
const OPERATIONS = new Set(['run', 'revise', 'review', 'deliver']);
const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const WORKSPACE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const textDecoder = new TextDecoder('utf-8', { fatal: true });

interface StoredProfessionalPackRequest {
  schemaVersion: 1;
  requestId: string;
  requestFingerprint: string;
  packId: string;
  executionId: string;
  operation: ProfessionalPackRunRequest['operation'];
  input: unknown;
  grantIds?: string[];
  origin: ProfessionalPackOrigin;
  expectedOrigin?: ProfessionalPackOrigin;
  workspaceId?: string;
  parentTaskId?: string;
  workflowId?: string;
  actionId?: string;
  /** Host-derived from the verified signed execution, never accepted from run input. */
  executionPurpose?: PackExecutionDeclaration['purpose'];
  deliveryScope?: PackExecutionDeclaration['deliveryScope'];
}

interface NormalizedRunRequest extends ProfessionalPackRunRequest {
  input: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function sameJson(left: unknown, right: unknown): boolean {
  return canonicalJson(left) === canonicalJson(right);
}

function hasPreflightResultMarker(result: unknown): boolean {
  if (!isRecord(result)) return false;
  if (result.currentStep === 'preflight' || result.preflightOnly === true) return true;
  if (isRecord(result.result) && (result.result.currentStep === 'preflight' || result.result.preflightOnly === true)) return true;
  if (!isRecord(result.outputs)) return false;
  return Object.values(result.outputs).some((output) => isRecord(output)
    && (output.currentStep === 'preflight' || output.preflightOnly === true));
}

function assertExecutionInputBinding(declaration: PackExecutionDeclaration, input: unknown): void {
  if (!declaration.deliveryScope) return;
  const delivery = isRecord(input) && isRecord(input.delivery) ? input.delivery : undefined;
  const requested = delivery?.scope ?? (isRecord(input) ? input.scope : undefined);
  if (requested === undefined) return;
  const ordinary = new Set(['ordinary', 'normal', 'redacted', 'redacted-summary', 'minimized']);
  const sensitive = new Set(['sensitive', 'sensitive-detail', 'sensitive-evidence', 'sensitive-original-export', 'sensitive-originals', 'contribution-base-detail', 'payslips']);
  const allowed = declaration.deliveryScope === 'sensitive' ? sensitive : ordinary;
  if (typeof requested !== 'string' || !allowed.has(requested)) {
    throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', '输入 scope 与签名 execution 的普通/敏感输出上下文不一致');
  }
}

function requestIdempotencyKey(requestId: string): string {
  return `${IDEMPOTENCY_PREFIX}${createHash('sha256').update(requestId, 'utf8').digest('hex')}`;
}

function fingerprintRequest(request: Omit<StoredProfessionalPackRequest, 'schemaVersion' | 'requestFingerprint' | 'origin'>): string {
  return createHash('sha256').update(canonicalJson(request), 'utf8').digest('hex');
}

function optionalExactString(value: unknown, field: string, expression: RegExp): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !expression.test(value)) {
    throw new ProfessionalPackServiceError('INVALID_INPUT', `${field}格式无效`);
  }
  return value;
}

function normalizeOrigin(origin: ProfessionalPackOrigin | undefined, field: string): ProfessionalPackOrigin | undefined {
  if (origin === undefined) return undefined;
  if (!isRecord(origin) || Object.keys(origin).some((key) => !['packId', 'version', 'releaseDigest', 'checkpointVersion'].includes(key))
    || typeof origin.packId !== 'string' || typeof origin.version !== 'string'
    || typeof origin.releaseDigest !== 'string' || !SHA256.test(origin.releaseDigest)
    || !Number.isSafeInteger(origin.checkpointVersion) || origin.checkpointVersion < 1) {
    throw new ProfessionalPackServiceError('INVALID_INPUT', `${field}无效`);
  }
  return clonePackJson(origin);
}

function normalizeGrantIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 128
    || value.some((id) => typeof id !== 'string' || !REQUEST_ID.test(id) || id.length > 128)
    || new Set(value).size !== value.length) {
    throw new ProfessionalPackServiceError('INVALID_INPUT', 'grantIds 必须是不重复的有效授权 ID 数组');
  }
  return [...value] as string[];
}

function normalizeRunRequest(input: ProfessionalPackRunRequest): NormalizedRunRequest {
  if (!isRecord(input)) throw new ProfessionalPackServiceError('INVALID_INPUT', '职业包运行请求必须是普通对象');
  const requestId = optionalExactString(input.requestId, 'requestId', REQUEST_ID)!;
  const packId = optionalExactString(input.packId, 'packId', WORKSPACE_ID)!;
  const executionId = optionalExactString(input.executionId, 'executionId', WORKSPACE_ID)!;
  if (!OPERATIONS.has(input.operation)) {
    throw new ProfessionalPackServiceError('INVALID_INPUT', 'operation 必须是 run、revise、review 或 deliver');
  }
  let clonedInput: unknown;
  try {
    clonedInput = clonePackJson(input.input);
    if (Buffer.byteLength(canonicalJson(clonedInput), 'utf8') > PACK_ENGINE_HOST_LIMITS.maxInputBytes) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '职业包输入超过 1 MB 限制');
    }
  } catch (error) {
    if (error instanceof ProfessionalPackServiceError) throw error;
    throw new ProfessionalPackServiceError('INVALID_INPUT', '职业包输入必须是有界、无访问器的安全 JSON', error);
  }
  const grantIds = normalizeGrantIds(input.grantIds);
  return {
    requestId,
    packId,
    executionId,
    operation: input.operation,
    input: clonedInput,
    ...(grantIds ? { grantIds } : {}),
    ...(optionalExactString(input.workspaceId, 'workspaceId', WORKSPACE_ID)
      ? { workspaceId: optionalExactString(input.workspaceId, 'workspaceId', WORKSPACE_ID) } : {}),
    ...(optionalExactString(input.parentTaskId, 'parentTaskId', WORKSPACE_ID)
      ? { parentTaskId: optionalExactString(input.parentTaskId, 'parentTaskId', WORKSPACE_ID) } : {}),
    ...(normalizeOrigin(input.expectedOrigin, 'expectedOrigin')
      ? { expectedOrigin: normalizeOrigin(input.expectedOrigin, 'expectedOrigin') } : {}),
    ...(optionalExactString(input.workflowId, 'workflowId', WORKSPACE_ID)
      ? { workflowId: optionalExactString(input.workflowId, 'workflowId', WORKSPACE_ID) } : {}),
    ...(optionalExactString(input.actionId, 'actionId', WORKSPACE_ID)
      ? { actionId: optionalExactString(input.actionId, 'actionId', WORKSPACE_ID) } : {}),
  };
}

function assertSameOrigin(actual: ProfessionalPackOrigin, expected: ProfessionalPackOrigin, message: string): void {
  if (!sameJson(actual, expected)) {
    throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', message);
  }
}

function taskTitle(release: VerifiedProfessionalPackExecution, request: NormalizedRunRequest): string {
  if (isRecord(request.input) && typeof request.input.title === 'string' && request.input.title.trim()) {
    return request.input.title.trim().slice(0, 200);
  }
  const action = request.actionId
    ? release.manifest.workspace.actions.find((candidate) => candidate.id === request.actionId)
    : release.manifest.workspace.actions.find((candidate) => candidate.operation === request.operation);
  const roleName = release.manifest.rolePack.name || release.manifest.packId;
  return `${roleName} · ${action?.label ?? release.declaration.id}`.slice(0, 200);
}

function latestPureEngineCheckpoint(task: RuntimeTask): unknown {
  const checkpoint = task.checkpoint;
  if (!checkpoint || typeof checkpoint.stepOutputs !== 'object' || !checkpoint.stepOutputs) return undefined;
  const outputs = Object.values(checkpoint.stepOutputs);
  for (let index = outputs.length - 1; index >= 0; index -= 1) {
    const step = outputs[index];
    if (step && typeof step === 'object' && 'checkpoint' in step && step.checkpoint !== undefined) return clonePackJson(step.checkpoint);
  }
  return undefined;
}

function withoutStepCheckpoint(output: PackStepOutput): PackStepOutput {
  if (output.checkpoint === undefined) return output;
  const { checkpoint: _checkpoint, ...capabilityOutput } = output;
  return capabilityOutput;
}

export function deliveryOnlyStepIds(manifest: VerifiedProfessionalPackExecution['manifest']): ReadonlySet<string> {
  const operations = new Map<string, Set<string>>();
  for (const declaration of manifest.executions) {
    for (const step of declaration.steps) {
      const current = operations.get(step.id) ?? new Set<string>();
      current.add(declaration.operation);
      operations.set(step.id, current);
    }
  }
  return new Set([...operations].filter(([, used]) => used.size === 1 && used.has('deliver')).map(([id]) => id));
}

export class ProfessionalPackTaskService {
  private readonly executor: PackExecutionExecutor;
  private readonly options: ProfessionalPackTaskServiceOptions;
  private changeNotifier?: () => void;

  constructor(options: ProfessionalPackTaskServiceOptions) {
    this.options = options;
    this.executor = new PackExecutionExecutor({
      ledger: options.ledger,
      quickJSExecutor: options.quickJSExecutor ?? executePackEngine,
      capabilityBroker: {
        execute: async (invocation) => {
          const metadata = this.metadataFor(this.task(invocation.executionId));
          if (!this.options.capabilityGrants) {
            if (metadata.grantIds) {
              throw Object.assign(new Error('任务指定了 grantIds，但宿主未注入可核验的能力授权仓库'), { code: 'GRANT_STORE_FAILED' });
            }
            return this.options.capabilityBroker.execute(invocation);
          }
          const all = await this.options.capabilityGrants.list().catch((error: unknown) => {
            throw Object.assign(new Error('任务能力授权仓库读取失败'), { code: 'GRANT_STORE_FAILED', cause: error });
          });
          const allowed = new Set(metadata.grantIds ?? []);
          const originGrants = all.filter((grant) => grant.packId === invocation.origin.packId
            && grant.releaseDigest === invocation.origin.releaseDigest);
          const bound = originGrants.filter((grant) => grant.capabilityId === invocation.call.capabilityId);
          const selectedSources = bound.filter((grant) => grant.sourcePaths && allowed.has(grant.id));
          if (bound.some((grant) => grant.sourcePaths) && !selectedSources.length) {
            throw Object.assign(new Error('来源授权不属于此任务选择的 grantIds'), { code: 'GRANT_NOT_FOUND' });
          }
          const grantIds = [...new Set([
            ...bound.filter((grant) => !grant.sourcePaths).map((grant) => grant.id),
            ...selectedSources.map((grant) => grant.id),
          ])];
          const sourceGrantIds = originGrants.filter((grant) => grant.capabilityId === 'source.read'
            && grant.sourcePaths && allowed.has(grant.id)).map((grant) => grant.id);
          return this.options.capabilityBroker.execute({ ...invocation, grantIds, sourceGrantIds });
        },
      },
      ...(options.createReviewId ? { createReviewId: options.createReviewId } : {}),
    });
  }

  setChangeNotifier(notifier: (() => void) | undefined): void {
    this.changeNotifier = notifier;
  }

  private notifyChanged(): void {
    try { this.changeNotifier?.(); } catch { /* UI notification never changes task outcomes. */ }
  }

  private task(taskId: string): RuntimeTask {
    try {
      const task = this.options.ledger.task(taskId);
      if (task.kind !== 'professional-pack') throw new Error('wrong task kind');
      return task;
    } catch (error) {
      throw new ProfessionalPackServiceError('TASK_NOT_FOUND', '职业包任务不存在或任务类型不匹配', error);
    }
  }

  private storedFingerprint(request: StoredProfessionalPackRequest): string {
    return fingerprintRequest({
      requestId: request.requestId,
      packId: request.packId,
      executionId: request.executionId,
      operation: request.operation,
      input: request.input,
      ...(request.grantIds ? { grantIds: request.grantIds } : {}),
      ...(request.expectedOrigin ? { expectedOrigin: request.expectedOrigin } : {}),
      ...(request.workspaceId ? { workspaceId: request.workspaceId } : {}),
      ...(request.parentTaskId ? { parentTaskId: request.parentTaskId } : {}),
      ...(request.workflowId ? { workflowId: request.workflowId } : {}),
      ...(request.actionId ? { actionId: request.actionId } : {}),
      ...(request.executionPurpose ? { executionPurpose: request.executionPurpose } : {}),
      ...(request.deliveryScope ? { deliveryScope: request.deliveryScope } : {}),
    });
  }

  private metadataFor(task: RuntimeTask): StoredProfessionalPackRequest {
    try {
      if (!task.prompt?.startsWith(TASK_METADATA_PREFIX)) throw new Error('missing metadata');
      const parsed: unknown = JSON.parse(task.prompt.slice(TASK_METADATA_PREFIX.length));
      if (!isRecord(parsed)) throw new Error('invalid metadata');
      const allowed = ['schemaVersion', 'requestId', 'requestFingerprint', 'packId', 'executionId', 'operation', 'input', 'grantIds', 'origin', 'expectedOrigin', 'workspaceId', 'parentTaskId', 'workflowId', 'actionId', 'executionPurpose', 'deliveryScope'];
      if (Object.keys(parsed).some((key) => !allowed.includes(key))) throw new Error('unknown metadata fields');
      if (parsed.executionPurpose !== undefined && !['preflight', 'business', 'delivery'].includes(String(parsed.executionPurpose))) {
        throw new Error('invalid execution purpose');
      }
      if (parsed.deliveryScope !== undefined && !['ordinary', 'sensitive'].includes(String(parsed.deliveryScope))) {
        throw new Error('invalid delivery scope');
      }
      const normalized = normalizeRunRequest(parsed as unknown as ProfessionalPackRunRequest);
      const origin = normalizeOrigin(parsed.origin as ProfessionalPackOrigin, 'origin');
      if (!origin || parsed.schemaVersion !== 1 || typeof parsed.requestFingerprint !== 'string' || !SHA256.test(parsed.requestFingerprint)) {
        throw new Error('invalid origin or schema');
      }
      const stored = clonePackJson(parsed) as unknown as StoredProfessionalPackRequest;
      if (stored.requestFingerprint !== this.storedFingerprint(stored)
        || task.idempotencyKey !== requestIdempotencyKey(stored.requestId)
        || !task.origin || !sameJson(task.origin, stored.origin)
        || task.workspaceId !== stored.workspaceId || task.parentTaskId !== stored.parentTaskId
        || normalized.packId !== stored.packId) {
        throw new Error('metadata binding mismatch');
      }
      return stored;
    } catch (error) {
      throw new ProfessionalPackServiceError('TASK_METADATA_INVALID', '职业包任务元数据缺失、被篡改或与账本绑定不一致，不能安全继续', error);
    }
  }

  private assertParentAndWorkspace(request: NormalizedRunRequest): string | undefined {
    if (!request.parentTaskId) return request.workspaceId;
    const parent = this.task(request.parentTaskId);
    if (parent.kind !== 'professional-pack' || !parent.origin) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '父任务不是具有签名来源的职业包任务');
    }
    const workspaceId = request.workspaceId ?? parent.workspaceId;
    if (workspaceId !== parent.workspaceId) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', 'parentTaskId 与 workspaceId 不属于同一工作区');
    }
    if (parent.origin && (parent.origin.packId !== request.packId
      || !request.expectedOrigin || !sameJson(parent.origin, request.expectedOrigin))) {
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', '父任务与当前职业包或期望版本不一致');
    }
    if (request.operation !== 'run') {
      if (parent.status !== 'completed') {
        throw new ProfessionalPackServiceError('PARENT_TASK_NOT_READY', '只有已完成父任务可以创建复核、修订或交付；等待复核必须走原 reviewId，失败或中断任务必须先按原路径恢复');
      }
      if (request.operation === 'deliver' && parent.result === undefined) {
        throw new ProfessionalPackServiceError('PARENT_TASK_NOT_READY', '父任务没有完整的公开业务结果，不能创建交付');
      }
      const parentMetadata = this.metadataFor(parent);
      const declaredPreflight = parentMetadata.executionPurpose === 'preflight';
      const legacyPreflight = parentMetadata.executionPurpose === undefined
        && /(?:^|[.-])preflight(?:$|[.-])/i.test(parentMetadata.executionId);
      if (declaredPreflight || legacyPreflight || hasPreflightResultMarker(parent.result)) {
        throw new ProfessionalPackServiceError('PREFLIGHT_PARENT_NOT_ALLOWED', '受理预检不是完整业务结果，不能直接复核、修订或交付；请明确启动完整运行');
      }
    }
    return workspaceId;
  }

  private selectExecution(
    packId: string,
    origin: ProfessionalPackOrigin | undefined,
    release: Awaited<ReturnType<ProfessionalPackTaskServiceOptions['repository']['readActive']>>,
    request: Pick<NormalizedRunRequest, 'executionId' | 'operation' | 'workflowId' | 'actionId'>,
  ): VerifiedProfessionalPackExecution {
    if (!release) {
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_NOT_FOUND', `职业包 ${packId} 没有已验证的活动版本，请先安装`);
    }
    if (origin) assertSameOrigin(release.origin, origin, '职业包活动版本与任务或 expectedOrigin 绑定不一致');
    const declaration = release.manifest.executions.find((candidate) => candidate.id === request.executionId);
    if (!declaration || declaration.operation !== request.operation) {
      throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', 'executionId 不在签名包白名单内，或与 operation 不匹配');
    }
    const actions = release.manifest.workspace.actions;
    if (request.actionId) {
      const action = actions.find((candidate) => candidate.id === request.actionId);
      if (!action || action.operation !== request.operation) {
        throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', 'actionId 不在签名工作区白名单内，或与 operation 不匹配');
      }
      const candidates = release.manifest.executions.filter((candidate) => candidate.operation === request.operation);
      const exact = candidates.find((candidate) => candidate.id === (action.executionId ?? action.id));
      if ((exact && exact.id !== declaration.id) || (action.executionId && !exact)
        || (!exact && candidates.length === 1 && candidates[0].id !== declaration.id)
        || (!exact && candidates.length !== 1)) {
        throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', 'actionId 与 executionId 的签名绑定不一致，已阻止启动');
      }
    } else if (actions.length && !actions.some((candidate) => candidate.operation === request.operation)) {
      throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', 'operation 未在签名工作区动作白名单中开放');
    }
    if (request.workflowId && !release.manifest.rolePack.workflows.some((workflow) => workflow.id === request.workflowId)) {
      throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', 'workflowId 不在签名角色包工作流白名单内');
    }
    const file = release.files.find((candidate) => candidate.path === release.manifest.runtime.entry);
    if (!file) throw new ProfessionalPackServiceError('ACTIVE_RELEASE_NOT_FOUND', '已验证职业包缺少 manifest.runtime.entry 对应文件');
    let code: string;
    try { code = textDecoder.decode(file.data); }
    catch (error) { throw new ProfessionalPackServiceError('ACTIVE_RELEASE_NOT_FOUND', '职业包入口文件不是有效 UTF-8 JavaScript 源码', error); }
    return {
      release,
      manifest: release.manifest,
      declaration,
      origin: clonePackJson(release.origin),
      code,
    };
  }

  private async verifiedExecution(
    request: Pick<NormalizedRunRequest, 'packId' | 'executionId' | 'operation' | 'workflowId' | 'actionId'>,
    origin?: ProfessionalPackOrigin,
    allowInstalledOrigin = false,
  ): Promise<VerifiedProfessionalPackExecution> {
    let release: Awaited<ReturnType<ProfessionalPackTaskServiceOptions['repository']['readUsableActive']>>;
    try {
      release = origin && allowInstalledOrigin
        ? await this.options.repository.readInstalledRelease(origin)
        : await this.options.repository.readUsableActive(request.packId);
    }
    catch (error) {
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', '职业包活动版本重新验证失败，不能继续执行', error);
    }
    return this.selectExecution(request.packId, origin, release, request);
  }

  private async assertEntitlement(packId: string): Promise<void> {
    try { await this.options.checkEntitlement(packId); }
    catch (error) {
      if (isProfessionalPackEntitlementError(error)) {
        throw new ProfessionalPackServiceError('ENTITLEMENT_REQUIRED', professionalPackErrorMessage(error), error);
      }
      throw error;
    }
  }

  /** Validate a view-scoped draft without creating a task, grant or idempotency record. */
  async validateDraftContext(key: ProfessionalPackDraftKey, options: { requireEntitlement: boolean }): Promise<void> {
    const parentTaskId = key.taskScope === 'new' ? undefined : key.taskScope;
    const normalized = normalizeRunRequest({
      requestId: 'draft-context',
      packId: key.packId,
      executionId: 'draft-view-validation',
      operation: 'run',
      input: {},
      ...(key.workspaceId ? { workspaceId: key.workspaceId } : {}),
      ...(parentTaskId ? { parentTaskId } : {}),
      expectedOrigin: key.origin,
    });
    this.assertParentAndWorkspace(normalized);
    if (options.requireEntitlement) await this.assertEntitlement(key.packId);
    let release: Awaited<ReturnType<ProfessionalPackTaskServiceOptions['repository']['readUsableActive']>>;
    try {
      release = parentTaskId
        ? await this.options.repository.readInstalledRelease(key.origin)
        : await this.options.repository.readUsableActive(key.packId);
    } catch (error) {
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', '职业包草稿 origin 重新验证失败，不能恢复', error);
    }
    if (!release) throw new ProfessionalPackServiceError('ACTIVE_RELEASE_NOT_FOUND', '职业包草稿对应的已验证版本不存在');
    const probe = release.manifest.executions.find((candidate) => candidate.operation === 'run');
    if (!probe) throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', '职业包签名 manifest 没有可验证的运行声明');
    this.selectExecution(key.packId, key.origin, release, { executionId: probe.id, operation: probe.operation });
    if (!release.manifest.workspace.views.some((view) => view.id === key.viewId)) {
      throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', '职业包草稿视图不在签名工作区白名单内');
    }
  }

  private async createOrFind(input: ProfessionalPackRunRequest): Promise<RuntimeTask> {
    const request = normalizeRunRequest(input);
    const idempotencyKey = requestIdempotencyKey(request.requestId);
    const existing = this.options.ledger.state.tasks.find((task) => task.idempotencyKey === idempotencyKey);
    if (existing) {
      const stored = this.metadataFor(existing);
      const candidate: StoredProfessionalPackRequest = {
        ...stored,
        requestFingerprint: fingerprintRequest({
          requestId: request.requestId,
          packId: request.packId,
          executionId: request.executionId,
          operation: request.operation,
          input: request.input,
          ...(request.grantIds ? { grantIds: request.grantIds } : {}),
          ...(request.expectedOrigin ? { expectedOrigin: request.expectedOrigin } : {}),
          ...(request.workspaceId ? { workspaceId: request.workspaceId } : {}),
          ...(request.parentTaskId ? { parentTaskId: request.parentTaskId } : {}),
          ...(request.workflowId ? { workflowId: request.workflowId } : {}),
          ...(request.actionId ? { actionId: request.actionId } : {}),
          ...(stored.executionPurpose ? { executionPurpose: stored.executionPurpose } : {}),
          ...(stored.deliveryScope ? { deliveryScope: stored.deliveryScope } : {}),
        }),
      };
      if (stored.requestFingerprint !== candidate.requestFingerprint) {
        throw new ProfessionalPackServiceError('REQUEST_CONFLICT', '相同 requestId 已绑定不同的包、输入、工作区、父任务或版本，不能重新绑定');
      }
      return existing;
    }

    const workspaceId = this.assertParentAndWorkspace(request);
    await this.assertEntitlement(request.packId);
    const verified = await this.verifiedExecution(request, request.expectedOrigin, Boolean(request.parentTaskId));
    assertExecutionInputBinding(verified.declaration, request.input);
    await this.options.prepareHostGrants?.(verified.origin);
    const stored: StoredProfessionalPackRequest = {
      schemaVersion: 1,
      requestId: request.requestId,
      requestFingerprint: fingerprintRequest({
        requestId: request.requestId,
        packId: request.packId,
        executionId: request.executionId,
        operation: request.operation,
        input: request.input,
        ...(request.grantIds ? { grantIds: request.grantIds } : {}),
        ...(request.expectedOrigin ? { expectedOrigin: request.expectedOrigin } : {}),
        ...(workspaceId ? { workspaceId } : {}),
        ...(request.parentTaskId ? { parentTaskId: request.parentTaskId } : {}),
        ...(request.workflowId ? { workflowId: request.workflowId } : {}),
        ...(request.actionId ? { actionId: request.actionId } : {}),
        ...(verified.declaration.purpose ? { executionPurpose: verified.declaration.purpose } : {}),
        ...(verified.declaration.deliveryScope ? { deliveryScope: verified.declaration.deliveryScope } : {}),
      }),
      packId: request.packId,
      executionId: request.executionId,
      operation: request.operation,
      input: request.input,
      ...(request.grantIds ? { grantIds: request.grantIds } : {}),
      origin: verified.origin,
      ...(request.expectedOrigin ? { expectedOrigin: request.expectedOrigin } : {}),
      ...(workspaceId ? { workspaceId } : {}),
      ...(request.parentTaskId ? { parentTaskId: request.parentTaskId } : {}),
      ...(request.workflowId ? { workflowId: request.workflowId } : {}),
      ...(request.actionId ? { actionId: request.actionId } : {}),
      ...(verified.declaration.purpose ? { executionPurpose: verified.declaration.purpose } : {}),
      ...(verified.declaration.deliveryScope ? { deliveryScope: verified.declaration.deliveryScope } : {}),
    };
    const task = await this.options.ledger.create({
      title: taskTitle(verified, request),
      kind: 'professional-pack',
      prompt: `${TASK_METADATA_PREFIX}${canonicalJson(stored)}`,
      origin: verified.origin,
      ...(verified.manifest.privacy?.classification === 'sensitive' ? { sensitive: true as const } : {}),
      ...(workspaceId ? { workspaceId } : {}),
      ...(request.parentTaskId ? { parentTaskId: request.parentTaskId } : {}),
      idempotencyKey,
    });
    const returned = this.metadataFor(task);
    if (returned.requestFingerprint !== stored.requestFingerprint) {
      throw new ProfessionalPackServiceError('REQUEST_CONFLICT', '相同 requestId 已绑定不同的包、输入、工作区、父任务或版本，不能重新绑定');
    }
    return task;
  }

  async createTask(input: ProfessionalPackRunRequest): Promise<RuntimeTask> {
    return this.createOrFind(input);
  }

  /** Create/start once. Repeating requestId never retries failed, paid, cancelled or unknown work. */
  async run(input: ProfessionalPackRunRequest): Promise<RuntimeTask> {
    const task = await this.createOrFind(input);
    if (task.status !== 'queued') return task;
    const running = await this.options.ledger.start(task.id);
    void this.executeTask(running).catch(async (error: unknown) => {
      const current = this.options.ledger.task(task.id);
      if (current.status === 'running' || current.status === 'awaiting_action') {
        await this.options.ledger.finish(task.id, undefined, professionalPackErrorMessage(error)).catch(() => undefined);
      }
    }).finally(() => this.notifyChanged());
    return running;
  }

  /** Explicit user recovery. The interpreter resumes only the durable completed prefix. */
  async resume(taskId: string): Promise<RuntimeTask> {
    const task = this.task(taskId);
    const metadata = this.metadataFor(task);
    if (metadata.operation === 'deliver' && hasPersistedDeliveryRejection(task.checkpoint)) {
      return this.options.ledger.failRecovered(task.id, '人工驳回交付，未生成或发布本次交付成果');
    }
    if (task.status === 'completed') return task;
    const running = task.status === 'queued'
      ? await this.options.ledger.start(taskId)
      : task.status === 'running' ? task : await this.options.ledger.start(taskId, true);
    return this.executeTask(running);
  }

  async executeTask(task: RuntimeTask): Promise<RuntimeTask> {
    try {
      const current = this.task(task.id);
      if (current.status === 'completed' || current.status === 'cancelled') return current;
      const metadata = this.metadataFor(current);
      try { await this.assertEntitlement(metadata.packId); }
      catch (error) {
        if (!isProfessionalPackEntitlementError(error) && !(error instanceof ProfessionalPackServiceError && error.code === 'ENTITLEMENT_REQUIRED')) throw error;
        if (current.status === 'queued') await this.options.ledger.start(current.id);
        else if (current.status !== 'running') await this.options.ledger.start(current.id, true);
        const running = this.options.ledger.task(current.id);
        await this.options.ledger.step({
          taskId: current.id,
          key: 'professional-pack-entitlement',
          title: '职业包授权检查',
          status: 'running',
          result: { awaitingAction: 'entitlement', code: 'ENTITLEMENT_REQUIRED' },
        });
        running.error = professionalPackErrorMessage(error);
        await this.options.ledger.awaitAction(current.id);
        return this.options.ledger.task(current.id);
      }
      const verified = await this.verifiedExecution(metadata, current.origin, true);
      const declaration: PackExecutionDeclaration = verified.declaration;
      if (metadata.executionPurpose !== declaration.purpose || metadata.deliveryScope !== declaration.deliveryScope) {
        throw new ProfessionalPackServiceError('TASK_METADATA_INVALID', '任务用途或输出 scope 与签名 execution 声明不一致');
      }
      assertExecutionInputBinding(declaration, metadata.input);
      if (declaration.operation === 'deliver' && hasPersistedDeliveryRejection(current.checkpoint)) {
        return this.options.ledger.failRecovered(current.id, '人工驳回交付，未生成或发布本次交付成果');
      }
      await this.options.prepareHostGrants?.(verified.origin);
      if (!current.origin) throw new ProfessionalPackServiceError('TASK_METADATA_INVALID', '职业包任务缺少已验证来源');
      let executionTask = this.options.ledger.task(current.id);
      if (!executionTask.checkpoint && metadata.parentTaskId) {
        const inherited = latestPureEngineCheckpoint(this.task(metadata.parentTaskId));
        if (inherited !== undefined) {
          const initial = initialPackExecutionCheckpoint(executionTask.id, current.origin);
          initial.initialEngineCheckpoint = inherited;
            const parentCheckpoint = this.task(metadata.parentTaskId).checkpoint;
          if (parentCheckpoint?.stepOutputs) {
            const parentExecutionCheckpoint = parentCheckpoint as unknown as PackExecutionCheckpoint;
            const obsoleteDeliverySteps = deliveryOnlyStepIds(verified.manifest);
            const preserve = (id: string) => !obsoleteDeliverySteps.has(id) || /[-.]publish$/.test(id);
            // Pure engine state is already carried by initialEngineCheckpoint. Preserve capability
            // outputs used by later actions, strip duplicate engine checkpoints, and do not carry
            // obsolete delivery-only intermediates into another generation. Publish receipts remain.
            const earlierCapabilities = Object.fromEntries(Object.entries(parentExecutionCheckpoint.inheritedStepOutputs ?? {})
              .filter(([id]) => preserve(id))
              .map(([id, output]) => [id, withoutStepCheckpoint(output)]));
            const directCapabilities = Object.fromEntries(Object.entries(parentExecutionCheckpoint.stepOutputs)
              .filter(([id]) => preserve(id))
              .map(([id, output]) => [id, withoutStepCheckpoint(output)]));
            initial.inheritedStepOutputs = clonePackJson({
              ...earlierCapabilities,
              ...directCapabilities,
            }) as Readonly<Record<string, PackStepOutput>>;
          }
          executionTask = await this.options.ledger.checkpoint(executionTask.id, initial as unknown as Record<string, unknown>);
        }
      }
      return await this.executor.execute({
        task: executionTask,
        manifest: verified.manifest,
        declaration,
        code: verified.code,
        input: metadata.input,
      });
    } finally {
      this.notifyChanged();
    }
  }

  async confirmReview(input: ProfessionalPackReviewRequest): Promise<RuntimeTask> {
    if (!isRecord(input) || typeof input.taskId !== 'string' || typeof input.reviewId !== 'string'
      || (input.stepId !== undefined && typeof input.stepId !== 'string')
      || (input.fingerprint !== undefined && (typeof input.fingerprint !== 'string' || !SHA256.test(input.fingerprint)))
      || (input.reason !== undefined && (typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 2_000))
      || (input.decision !== undefined && input.decision !== 'approve' && input.decision !== 'reject')
      || (input.reviewer !== undefined && (typeof input.reviewer !== 'string' || !input.reviewer.trim() || input.reviewer.length > 200))
      || (input.subjectId !== undefined && (typeof input.subjectId !== 'string' || !input.subjectId.trim() || input.subjectId.length > 128))
      || (input.subjectRevision !== undefined && (!Number.isSafeInteger(input.subjectRevision) || input.subjectRevision < 1))) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '审核确认参数无效；可提供 stepId 和 64 位审核指纹进行双重核对');
    }
    const task = this.task(input.taskId);
    const metadata = this.metadataFor(task);
    const checkpoint = task.checkpoint as unknown as PackExecutionCheckpoint | undefined;
    const pending = checkpoint?.pendingReview;
    if (!pending || pending.reviewId !== input.reviewId
      || (input.stepId !== undefined && pending.stepId !== input.stepId)
      || (input.fingerprint !== undefined && pending.fingerprint !== input.fingerprint)) {
      throw new ProfessionalPackServiceError('REVIEW_CONFIRMATION_INVALID', '审核确认与当前持久化审核指纹不匹配，未执行后续步骤');
    }
    await this.assertEntitlement(metadata.packId);
    const verified = await this.verifiedExecution(metadata, task.origin, true);
    const confirmed = await this.executor.confirmReview({
      task,
      manifest: verified.manifest,
      declaration: verified.declaration,
      code: verified.code,
      input: metadata.input,
    }, {
      reviewId: pending.reviewId,
      stepId: pending.stepId,
      fingerprint: pending.fingerprint,
      ...(input.decision ? { decision: input.decision } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.reviewer ? { reviewer: input.reviewer } : {}),
      ...(input.subjectId ? { subjectId: input.subjectId } : {}),
      ...(input.subjectRevision ? { subjectRevision: input.subjectRevision } : {}),
    });
    this.notifyChanged();
    return confirmed;
  }

  async cancel(taskId: string): Promise<RuntimeTask> {
    this.task(taskId);
    try { return await this.executor.cancel(taskId); }
    finally { this.notifyChanged(); }
  }
}

export function registerProfessionalPackTaskService(
  service: ProfessionalPackTaskService,
  registration: ProfessionalPackTaskRegistration,
): void {
  service.setChangeNotifier(registration.notifyChanged);
  registration.registerExecutor('professional-pack', async (task) => { await service.executeTask(task); });
  registration.registerCanceller('professional-pack', (task) => {
    void service.cancel(task.id).catch(() => undefined);
  });
}
