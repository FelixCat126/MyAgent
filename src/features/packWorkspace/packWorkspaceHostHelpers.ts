import type {
  ProfessionalPackActiveDetails,
  ProfessionalPackSourceSelection,
} from '../packs/api';
import {
  PROFESSIONAL_PACK_BUNDLE_SCHEMA_VERSION,
  PROFESSIONAL_PACK_HOST_API_VERSION,
  type ProfessionalPackBundleManifest,
  type ProfessionalPackOrigin,
  type PackUiControl,
  type PackWorkspaceDeclaration,
} from '../packs/types';
import type { RuntimeTask, TaskStatus } from '../runtime/api';
import { professionalPackResultEnvelope } from '../packs/resultEnvelope';
import type {
  PackWorkspaceInput,
  PackWorkspaceOperation,
} from './types';
import { cloneWorkspaceInput, getWorkspaceValue, setWorkspaceValue } from './workspaceData';
import { PACK_WORKSPACE_SCHEMA_VERSION } from './validateWorkspaceDeclaration';

export const STATUS_LABELS: Record<TaskStatus, string> = {
  queued: '等待执行',
  running: '运行中',
  awaiting_action: '等待处理',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
};

const TASK_METADATA_PREFIX = 'myagent:professional-pack-task:v1:';

export function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export function hostIdentifier(prefix: 'req' | 'gen'): string {
  // Preserve UUID entropy without long digit runs that sensitive packs reject as possible identity data.
  return `${prefix}-${crypto.randomUUID().replace(/\d/g, (digit) => String.fromCharCode(97 + Number(digit)))}`;
}

export function hostRequestId(): string {
  return hostIdentifier('req');
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

export function taskMetadata(task: RuntimeTask | undefined): Record<string, unknown> | undefined {
  if (!task?.prompt?.startsWith(TASK_METADATA_PREFIX)) return undefined;
  try {
    const parsed: unknown = JSON.parse(task.prompt.slice(TASK_METADATA_PREFIX.length));
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** RuntimeTask deliberately stays generic; professional tasks persist their draft in signed metadata. */
export function professionalPackTaskInput(task: RuntimeTask | undefined): PackWorkspaceInput {
  if (!task) return {};
  const direct = (task as RuntimeTask & { input?: unknown }).input;
  if (isRecord(direct)) return cloneWorkspaceInput(direct);
  const metadataInput = taskMetadata(task)?.input;
  if (isRecord(metadataInput)) return cloneWorkspaceInput(metadataInput);
  const checkpointInput = task.checkpoint?.input;
  return isRecord(checkpointInput) ? cloneWorkspaceInput(checkpointInput) : {};
}

export function stringIds(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string' && Boolean(item)))]
    : [];
}

export function professionalPackTaskGrantIds(task: RuntimeTask | undefined): string[] {
  if (!task) return [];
  const direct = (task as RuntimeTask & { grantIds?: unknown }).grantIds;
  return stringIds(direct).concat(stringIds(taskMetadata(task)?.grantIds), stringIds(task.checkpoint?.grantIds))
    .filter((id, index, all) => all.indexOf(id) === index);
}

export function compatibilityIssue(packId: string, details: ProfessionalPackActiveDetails): string {
  const { manifest, origin } = details;
  if (!manifest || !origin) return '活动版本缺少 origin 或 manifest';
  if (origin.packId !== packId || manifest.packId !== packId) return '活动版本的 packId 与当前工作区不匹配';
  if (manifest.schemaVersion !== PROFESSIONAL_PACK_BUNDLE_SCHEMA_VERSION) {
    return `manifest schemaVersion ${String(manifest.schemaVersion)} 不受支持，需要 ${PROFESSIONAL_PACK_BUNDLE_SCHEMA_VERSION}`;
  }
  if (manifest.hostApiVersion !== PROFESSIONAL_PACK_HOST_API_VERSION || manifest.runtime?.apiVersion !== PROFESSIONAL_PACK_HOST_API_VERSION) {
    return `职业包 Host API 与宿主 ${PROFESSIONAL_PACK_HOST_API_VERSION} 不兼容`;
  }
  if (manifest.workspace?.schemaVersion !== PACK_WORKSPACE_SCHEMA_VERSION) {
    return `工作区 schemaVersion ${String(manifest.workspace?.schemaVersion)} 不受支持，需要 ${PACK_WORKSPACE_SCHEMA_VERSION}`;
  }
  if (origin.version !== manifest.version) return `活动版本 ${origin.version} 与 manifest 版本 ${manifest.version} 不一致`;
  return '';
}

export function professionalPackOriginKey(origin: ProfessionalPackOrigin | undefined): string {
  return origin ? JSON.stringify([origin.packId, origin.version, origin.releaseDigest, origin.checkpointVersion]) : '';
}

export function sameProfessionalPackOrigin(left: ProfessionalPackOrigin, right: ProfessionalPackOrigin): boolean {
  return professionalPackOriginKey(left) === professionalPackOriginKey(right);
}

export function executionIdForAction(
  manifest: ProfessionalPackBundleManifest,
  operation: PackWorkspaceOperation,
  actionId: string,
): string {
  const action = manifest.workspace.actions.find((candidate) => candidate.id === actionId && candidate.operation === operation);
  if (!action) throw new Error('当前操作不在签名工作区白名单内');
  const candidates = manifest.executions.filter((candidate) => candidate.operation === operation);
  const exact = candidates.find((candidate) => candidate.id === (action.executionId ?? actionId));
  if (exact) return exact.id;
  if (action.executionId) throw new Error(`操作 ${actionId} 绑定的签名执行 ${action.executionId} 不存在或 operation 不匹配，已阻止启动`);
  if (candidates.length === 1) return candidates[0].id;
  throw new Error(`操作 ${actionId} 没有唯一匹配的签名执行声明，已阻止启动`);
}

const HOST_MANAGED_CONTROL_PATHS = new Set([
  'requestId', 'lineageId', 'schemaVersion', 'revision', 'expectedRevision', 'generationId',
  'delivery.generationId', 'changedAt', 'review.expectedRevision', 'review.decidedAt',
  'searchedAt',
  'engineRequest.schemaVersion', 'engineRequest.operation', 'engineRequest.expectedRevision',
]);

function declaredControl(workspace: PackWorkspaceDeclaration, path: string): PackUiControl | undefined {
  return workspace.views.flatMap((view) => view.controls).find((control) => control.path === path);
}

function setDeclaredValue(
  input: PackWorkspaceInput,
  workspace: PackWorkspaceDeclaration,
  path: string,
  value: unknown,
): void {
  if (!declaredControl(workspace, path)) return;
  const next = setWorkspaceValue(input, path, value);
  if (isRecord(next)) {
    for (const key of Object.keys(input)) delete input[key];
    Object.assign(input, next);
  }
}

const REVIEW_DECISION_MANAGED_PATHS = new Set(['issueId', 'fingerprint', 'issueRevision', 'decidedAt']);

function fingerprintDecisionControl(workspace: PackWorkspaceDeclaration): Extract<PackUiControl, { kind: 'array' }> | undefined {
  const control = declaredControl(workspace, 'decisions');
  return control?.kind === 'array'
    && control.itemFields.some((field) => field.path === 'issueId')
    && control.itemFields.some((field) => field.path === 'fingerprint') ? control : undefined;
}

/** Protocol identifiers stay signed requirements, but are not business questions for the user. */
export function presentedWorkspace(workspace: PackWorkspaceDeclaration): PackWorkspaceDeclaration {
  return {
    ...workspace,
    views: workspace.views.map((view) => ({
      ...view,
      controls: view.controls.filter((control) => !HOST_MANAGED_CONTROL_PATHS.has(control.path)).map((control) => {
        if (control.kind !== 'array' || control.path !== 'decisions'
          || !control.itemFields.some((field) => field.path === 'issueId')
          || !control.itemFields.some((field) => field.path === 'fingerprint')) return control;
        return { ...control, itemFields: control.itemFields.filter((field) => !REVIEW_DECISION_MANAGED_PATHS.has(field.path)) };
      }),
    })),
  };
}

function sourceRecordDefaults(fields: PackUiControl[]): Record<string, unknown> {
  let record: Record<string, unknown> = {};
  for (const field of fields) {
    let value: unknown;
    if (field.kind === 'checkbox') value = false;
    else if (field.kind === 'array' || field.kind === 'table') value = [];
    else if (field.kind === 'json') value = null;
    else if (field.kind === 'source-picker') value = field.multiple ? [] : '';
    else if (['text', 'textarea', 'number', 'date', 'select'].includes(field.kind)) value = '';
    if (value !== undefined) record = setWorkspaceValue(record, field.path, value) as Record<string, unknown>;
  }
  return record;
}

export function sourceRecordsForSelection(
  workspace: PackWorkspaceDeclaration,
  currentInput: PackWorkspaceInput,
  files: ProfessionalPackSourceSelection['files'],
): unknown[] | undefined {
  const sourceControl = workspace.views.flatMap((view) => view.controls)
    .find((control): control is Extract<PackUiControl, { kind: 'array' }> => control.kind === 'array' && control.path === 'sources');
  if (!sourceControl) return undefined;
  const fields = sourceControl.itemFields;
  const tableSource = fields.some((field) => /^(?:sheet|range)$/.test(field.path) || /\.(?:sheet|range)$/.test(field.path));
  const eligible = tableSource ? files.filter((file) => /\.(?:xlsx|csv)$/i.test(file.name)) : files;
  if (!eligible.length) return undefined;
  const existing = getWorkspaceValue(currentInput, 'sources');
  const records = Array.isArray(existing)
    ? existing.map((item) => isRecord(item) ? cloneWorkspaceInput(item) : item) : [];
  const field = (path: string): PackUiControl | undefined => fields.find((candidate) => candidate.path === path);
  const setField = (record: Record<string, unknown>, path: string, value: unknown): void => {
    if (field(path)) Object.assign(record, setWorkspaceValue(record, path, value) as Record<string, unknown>);
  };
  for (const file of eligible) {
    let index = records.findIndex((record) => isRecord(record) && getWorkspaceValue(record, 'path') === file.path);
    if (index < 0) index = records.findIndex((record) => isRecord(record)
      && !String(getWorkspaceValue(record, 'path') ?? '').trim()
      && !String(getWorkspaceValue(record, 'sourceId') ?? getWorkspaceValue(record, 'id') ?? '').trim());
    if (index < 0) {
      index = records.length;
      records.push(sourceRecordDefaults(fields));
    }
    if (!isRecord(records[index])) records[index] = sourceRecordDefaults(fields);
    const record = records[index] as Record<string, unknown>;
    Object.assign(record, setWorkspaceValue(record, 'path', file.path) as Record<string, unknown>);
    setField(record, 'name', file.name);
    setField(record, 'mimeType', file.type);
    for (const idPath of ['sourceId', 'id']) {
      if (!field(idPath) || String(getWorkspaceValue(record, idPath) ?? '').trim()) continue;
      const used = new Set(records.flatMap((item) => isRecord(item) ? [String(getWorkspaceValue(item, idPath) ?? '')] : []));
      let suffix = Math.max(1, index + 1);
      while (used.has(`SOURCE-${suffix}`)) suffix += 1;
      setField(record, idPath, `SOURCE-${suffix}`);
    }
    const quality = field('quality');
    if (quality?.kind === 'select' && quality.options.some((option) => option.value === 'unknown')
      && !String(getWorkspaceValue(record, 'quality') ?? '').trim()) {
      setField(record, 'quality', 'unknown');
    }
  }
  return records;
}

const RUN_TRANSIENT_INPUT_KEYS = [
  'review', 'decisions', 'delivery', 'generationId', 'correction', 'continuation',
  'revisionReason', 'changedAt', 'changes', 'expectedRevision', 'parentRequestId', 'carryForward',
  'finalFreeze', 'submissionReceipts', 'clarifications', 'priceApprovals', 'packageReviews',
] as const;

export function withExecutionIdentifiers(
  input: PackWorkspaceInput,
  operation: PackWorkspaceOperation,
  requestId: string,
  parentRevision = 0,
  workspace: PackWorkspaceDeclaration,
  rootTask?: RuntimeTask,
  currentTask?: RuntimeTask,
  actionId?: string,
): PackWorkspaceInput {
  const next = cloneWorkspaceInput(input);
  if (operation === 'run') {
    for (const key of RUN_TRANSIENT_INPUT_KEYS) delete next[key];
    setDeclaredValue(next, workspace, 'searchedAt', Date.now());
  }
  if (actionId) {
    const actionViewId = workspace.actions.find((action) => action.id === actionId)?.viewId;
    const usesSourceRevisions = workspace.views.find((view) => view.id === actionViewId)?.controls
      .some((control) => control.path === 'sourceRevisions' || control.path.startsWith('sourceRevisions.'));
    if (!usesSourceRevisions) delete next.sourceRevisions;
  }
  if (operation === 'revise' && actionId === 'intake.revise') {
    delete next.expectedSourceFingerprint;
  }
  if (operation === 'revise' && actionId === 'revise-audit-sources') {
    delete next.audit;
  }
  if (operation === 'revise' && actionId === 'revise-audit') {
    delete next.sources;
  }
  if (operation === 'deliver' && next.scope === 'redacted-summary') {
    delete next.authorization;
  }
  if (isRecord(next.lossClaim)) {
    const claimInput = isRecord(next.lossClaim.input) ? next.lossClaim.input : {};
    const items = Array.isArray(claimInput.items) ? claimInput.items : [];
    const hasScenario = typeof next.lossClaim.scenarioId === 'string' && Boolean(next.lossClaim.scenarioId.trim());
    const hasReason = typeof next.lossClaim.reason === 'string' && Boolean(next.lossClaim.reason.trim());
    if (!hasScenario && !hasReason && items.length === 0) delete next.lossClaim;
  }
  if (isRecord(next.sensitiveExport)) {
    const entries = Object.entries(next.sensitiveExport);
    if (entries.every(([key, value]) => key === 'materialIds' && Array.isArray(value) && value.length === 0)) {
      delete next.sensitiveExport;
    }
  }
  next.operation = operation;
  if (operation === 'run' || operation === 'revise' || !String(next.requestId ?? '').trim()) {
    next.requestId = requestId;
  }
  const inheritedRevision = Number.isSafeInteger(next.revision) && Number(next.revision) > 0 ? Number(next.revision) : 0;
  const currentRevision = parentRevision > 0 ? parentRevision : inheritedRevision;
  const nextRevision = operation === 'run' ? 1 : operation === 'revise' ? currentRevision + 1 : currentRevision;
  if (nextRevision > 0) {
    next.revision = nextRevision;
    setDeclaredValue(next, workspace, 'revision', nextRevision);
  }
  setDeclaredValue(next, workspace, 'schemaVersion', 1);
  setDeclaredValue(next, workspace, 'engineRequest.schemaVersion', 1);
  if (operation === 'run' || operation === 'revise') {
    setDeclaredValue(next, workspace, 'engineRequest.operation', operation);
  }
  if (operation !== 'run') {
    setDeclaredValue(next, workspace, 'expectedRevision', currentRevision);
    setDeclaredValue(next, workspace, 'review.expectedRevision', currentRevision);
    if (isRecord(next.review) && Object.prototype.hasOwnProperty.call(next.review, 'expectedRevision')) {
      next.review = { ...next.review, expectedRevision: currentRevision };
    }
  }
  if (operation === 'revise') {
    setDeclaredValue(next, workspace, 'engineRequest.expectedRevision', currentRevision);
    const changedAt = declaredControl(workspace, 'changedAt')?.kind === 'number' ? Date.now() : new Date().toISOString();
    setDeclaredValue(next, workspace, 'changedAt', changedAt);
  }
  if (operation === 'review') {
    const decidedAt = declaredControl(workspace, 'review.decidedAt')?.kind === 'number' ? Date.now() : new Date().toISOString();
    setDeclaredValue(next, workspace, 'review.decidedAt', decidedAt);
    if (isRecord(next.review) && Object.prototype.hasOwnProperty.call(next.review, 'decidedAt')) {
      next.review = { ...next.review, decidedAt };
    }
    const control = fingerprintDecisionControl(workspace);
    if (control && Array.isArray(next.decisions)) {
      const issues = currentReviewIssues(currentTask);
      next.decisions = next.decisions.map((value, index) => {
        let decision = isRecord(value) ? cloneWorkspaceInput(value) : {};
        const decisionIssueId = getWorkspaceValue(decision, 'issueId');
        const issue = issues.find((candidate) => (candidate.id ?? candidate.issueId) === decisionIssueId) ?? issues[index];
        const set = (path: string, fieldValue: unknown): void => {
          if (control.itemFields.some((field) => field.path === path)) {
            decision = setWorkspaceValue(decision, path, fieldValue) as PackWorkspaceInput;
          }
        };
        if (issue) {
          set('issueId', issue.id ?? issue.issueId);
          set('fingerprint', issue.fingerprint);
        }
        set('issueRevision', currentRevision);
        const timeControl = control.itemFields.find((field) => field.path === 'decidedAt');
        set('decidedAt', timeControl?.kind === 'number' ? Date.now() : new Date().toISOString());
        return decision;
      });
      const uniqueDecisions = new Set<string>();
      next.decisions = (next.decisions as unknown[]).filter((decision) => {
        const key = [
          String(getWorkspaceValue(decision, 'issueId') ?? ''),
          String(getWorkspaceValue(decision, 'fingerprint') ?? ''),
          String(getWorkspaceValue(decision, 'issueRevision') ?? ''),
          String(getWorkspaceValue(decision, 'decision') ?? ''),
        ].join('|');
        if (uniqueDecisions.has(key)) return false;
        uniqueDecisions.add(key);
        return true;
      });
    }
  }
  if (declaredControl(workspace, 'lineageId')) {
    const rootLineage = professionalPackTaskInput(rootTask).lineageId;
    const inheritedLineage = typeof rootLineage === 'string' && rootLineage.trim()
      ? rootLineage : rootTask?.id ?? (typeof next.lineageId === 'string' && next.lineageId.trim() ? next.lineageId : '');
    setDeclaredValue(next, workspace, 'lineageId', operation === 'run' ? `lineage-${requestId}` : inheritedLineage || `lineage-${requestId}`);
  }
  if (operation === 'deliver') {
    const generationId = hostIdentifier('gen');
    const topLevelGeneration = declaredControl(workspace, 'generationId');
    if (topLevelGeneration) setDeclaredValue(next, workspace, 'generationId', generationId);
    const currentDelivery = isRecord(next.delivery) ? next.delivery : {};
    next.delivery = { ...currentDelivery, generationId };
  }
  return next;
}

export function compareTasks(left: RuntimeTask, right: RuntimeTask): number {
  return right.updatedAt - left.updatedAt || right.createdAt - left.createdAt || right.id.localeCompare(left.id);
}

export function professionalPackTaskLineage(task: RuntimeTask | undefined, tasks: RuntimeTask[]): RuntimeTask[] {
  if (!task) return [];
  const byId = new Map(tasks.map((candidate) => [candidate.id, candidate]));
  const lineage: RuntimeTask[] = [];
  const visited = new Set<string>();
  let current: RuntimeTask | undefined = task;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    lineage.unshift(current);
    current = current.parentTaskId ? byId.get(current.parentTaskId) : undefined;
  }
  return lineage;
}

function revisionNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function nestedRevision(value: unknown, depth = 0): number | undefined {
  if (!isRecord(value) || depth > 4) return undefined;
  const direct = revisionNumber(value.revision);
  if (direct !== undefined) return direct;
  for (const key of ['result', 'output', 'calculation', 'engine', 'state', 'checkpoint']) {
    const nested = nestedRevision(value[key], depth + 1);
    if (nested !== undefined) return nested;
  }
  return undefined;
}

export function currentTaskRevision(task: RuntimeTask | undefined): number {
  const envelope = professionalPackResultEnvelope(task?.result);
  const explicitRevision = revisionNumber(envelope?.revision)
    ?? (isRecord(envelope?.result) ? revisionNumber(envelope.result.revision) : undefined);
  if (explicitRevision !== undefined) return explicitRevision;
  const checkpointRevision = nestedRevision(task?.checkpoint);
  if (checkpointRevision !== undefined) return checkpointRevision;
  if (isRecord(task?.checkpoint) && isRecord(task.checkpoint.stepOutputs)) {
    for (const value of Object.values(task.checkpoint.stepOutputs).reverse()) {
      const revision = nestedRevision(value);
      if (revision !== undefined) return revision;
    }
  }
  const result = task?.result;
  if (!isRecord(result) || !isRecord(result.outputs)) return 0;
  for (const value of Object.values(result.outputs)) {
    const revision = nestedRevision(value);
    if (revision !== undefined) return revision;
  }
  return 0;
}

/** Read only public task results, never sealed checkpoints, for review drafts. */
function publicIssueRecords(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

function currentReviewIssues(task: RuntimeTask | undefined): Record<string, unknown>[] {
  const outputs = isRecord(task?.result) && isRecord(task.result.outputs) ? Object.values(task.result.outputs).reverse() : [];
  const latest = outputs[0];
  if (isRecord(latest) && !isRecord(latest.output)) {
    const result = isRecord(latest.result) ? latest.result : latest;
    if (Array.isArray(result.issues)) return publicIssueRecords(result.issues);
  }
  const envelope = professionalPackResultEnvelope(task?.result);
  if (envelope) {
    if (Array.isArray(envelope.issues)) return publicIssueRecords(envelope.issues);
    if (isRecord(envelope.result) && Array.isArray(envelope.result.issues)) return publicIssueRecords(envelope.result.issues);
    return [];
  }
  for (const output of outputs) {
    if (!isRecord(output) || isRecord(output.output)) continue;
    const result = isRecord(output.result) ? output.result : output;
    if (Array.isArray(result.issues)) return publicIssueRecords(result.issues);
  }
  return [];
}

export function withReviewDecisionDrafts(
  input: PackWorkspaceInput,
  workspace: PackWorkspaceDeclaration | undefined,
  task: RuntimeTask | undefined,
): PackWorkspaceInput {
  if (!workspace || !task) return input;
  const control = fingerprintDecisionControl(workspace);
  if (!control) return input;
  const revision = currentTaskRevision(task);
  const issueKeys = new Set<string>();
  const issues = currentReviewIssues(task).filter((issue) =>
    (issue.status === undefined || issue.status === 'pending')
    && (issue.resolution === undefined || issue.resolution === 'review')).filter((issue) => {
    const key = `${String(issue.id ?? issue.issueId)}|${String(issue.fingerprint)}`;
    if (issueKeys.has(key)) return false;
    issueKeys.add(key);
    return true;
  });
  if (!issues.length) return input;
  const next = cloneWorkspaceInput(input);
  next.decisions = issues.map((issue) => {
    let decision: PackWorkspaceInput = {};
    const set = (path: string, value: unknown): void => {
      if (control.itemFields.some((field) => field.path === path)) {
        decision = setWorkspaceValue(decision, path, value) as PackWorkspaceInput;
      }
    };
    set('issueId', issue.id ?? issue.issueId);
    set('fingerprint', issue.fingerprint);
    set('issueRevision', revision);
    const decidedAt = control.itemFields.find((field) => field.path === 'decidedAt');
    set('decidedAt', decidedAt?.kind === 'number' ? Date.now() : new Date().toISOString());
    return decision;
  });
  return next;
}

export function draftNeedsSourceReauthorization(workspace: PackWorkspaceDeclaration, input: PackWorkspaceInput, viewId: string): boolean {
  const view = workspace.views.find((candidate) => candidate.id === viewId);
  return Boolean(view?.controls.some((control) => {
    if (control.kind !== 'source-picker') return false;
    const value = getWorkspaceValue(input, control.path);
    return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && value !== '';
  }));
}
