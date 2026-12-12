import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiPackage } from 'react-icons/fi';
import type {
  ProfessionalPackActiveDetails,
  ProfessionalPackDraftKey,
  ProfessionalPackDraftPayload,
  ProfessionalPackRendererAPI,
  ProfessionalPackRunInput,
  ProfessionalPackSourceSelection,
} from '../packs/api';
import {
  PROFESSIONAL_PACK_BUNDLE_SCHEMA_VERSION,
  PROFESSIONAL_PACK_HOST_API_VERSION,
  type ProfessionalPackBundleManifest,
  type ProfessionalPackOrigin,
  type PackUiControl,
  type PackUiAction,
  type PackWorkspaceDeclaration,
} from '../packs/types';
import type { RuntimeAPI, RuntimeSnapshot, RuntimeTask, TaskStatus } from '../runtime/api';
import { professionalPackResultEnvelope } from '../packs/resultEnvelope';
import { canonicalJson } from '../entitlement/canonical';
import { DeclarativePackWorkspace } from './DeclarativePackWorkspace';
import { PackTaskTimeline } from './PackTaskTimeline';
import { PackRevisionComparison } from './PackRevisionComparison';
import { professionalPackOperationUnavailableReason, professionalPackTimeline } from './professionalPackTaskProjection';
import type {
  PackSourcePickerControl,
  PackWorkspaceDraftRestore,
  PackWorkspaceInput,
  PackWorkspaceOperation,
} from './types';
import { cloneWorkspaceInput, getWorkspaceValue, setWorkspaceValue } from './workspaceData';
import { PACK_WORKSPACE_SCHEMA_VERSION } from './validateWorkspaceDeclaration';

export interface ProfessionalPackWorkspaceHostProps {
  packId: string;
  active: boolean;
  initialTaskId?: string;
  workspaceId?: string;
}

type ProfessionalPackWorkspaceHostAPI = Pick<
  ProfessionalPackRendererAPI,
  'professionalPackActive' | 'professionalPackDetails' | 'professionalPackChooseSources' | 'professionalPackDiscoverWorkbooks' | 'professionalPackRun'
  | 'professionalPackDraftGet' | 'professionalPackDraftSave' | 'professionalPackDraftClear'
> & Pick<RuntimeAPI, 'runtimeGetState' | 'onRuntimeChanged'> & {
  openLocalFile(arg: { path: string }): Promise<{ ok: boolean; error?: string }>;
};

type LoadState = 'loading' | 'ready' | 'missing' | 'incompatible' | 'error' | 'task-missing';

interface PendingProfessionalPackRequest {
  fingerprint: string;
  request: ProfessionalPackRunInput;
  taskId?: string;
  draftKey?: ProfessionalPackDraftKey;
  draftScopeKey?: string;
}

interface HistoricalDetailsState {
  originKey: string;
  details: ProfessionalPackActiveDetails | null;
  loadState: LoadState;
  loadError: string;
}

const TASK_METADATA_PREFIX = 'myagent:professional-pack-task:v1:';
const STATUS_LABELS: Record<TaskStatus, string> = {
  queued: '等待执行',
  running: '运行中',
  awaiting_action: '等待处理',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
};
const controlClass = 'mt-1 min-w-64 max-w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 outline-none focus:border-cyan-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';

function api(): ProfessionalPackWorkspaceHostAPI {
  return window.electron as unknown as ProfessionalPackWorkspaceHostAPI;
}

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function hostIdentifier(prefix: 'req' | 'gen'): string {
  // Preserve UUID entropy without long digit runs that sensitive packs reject as possible identity data.
  return `${prefix}-${crypto.randomUUID().replace(/\d/g, (digit) => String.fromCharCode(97 + Number(digit)))}`;
}

function hostRequestId(): string {
  return hostIdentifier('req');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function taskMetadata(task: RuntimeTask | undefined): Record<string, unknown> | undefined {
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

function stringIds(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string' && Boolean(item)))]
    : [];
}

function professionalPackTaskGrantIds(task: RuntimeTask | undefined): string[] {
  if (!task) return [];
  const direct = (task as RuntimeTask & { grantIds?: unknown }).grantIds;
  return stringIds(direct) .concat(stringIds(taskMetadata(task)?.grantIds), stringIds(task.checkpoint?.grantIds))
    .filter((id, index, all) => all.indexOf(id) === index);
}

function compatibilityIssue(packId: string, details: ProfessionalPackActiveDetails): string {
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

function professionalPackOriginKey(origin: ProfessionalPackOrigin | undefined): string {
  return origin ? JSON.stringify([origin.packId, origin.version, origin.releaseDigest, origin.checkpointVersion]) : '';
}

function sameProfessionalPackOrigin(left: ProfessionalPackOrigin, right: ProfessionalPackOrigin): boolean {
  return professionalPackOriginKey(left) === professionalPackOriginKey(right);
}

function executionIdForAction(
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
function presentedWorkspace(workspace: PackWorkspaceDeclaration): PackWorkspaceDeclaration {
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

function sourceRecordsForSelection(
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

function withExecutionIdentifiers(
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
    // Source revisions replay from the sealed checkpoint baseline, not an inherited full snapshot.
    delete next.audit;
  }
  if (operation === 'revise' && actionId === 'revise-audit') {
    // Audit revisions are pure structured snapshots; retaining the material-page
    // source envelope would incorrectly turn them into an unsupported table revise.
    delete next.sources;
  }
  if (operation === 'deliver' && next.scope === 'redacted-summary') {
    // Declarative nested controls may materialize an empty authorization object.
    // Ordinary customs delivery must not carry even that empty sensitive grant.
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

function compareTasks(left: RuntimeTask, right: RuntimeTask): number {
  return right.updatedAt - left.updatedAt || right.createdAt - left.createdAt || right.id.localeCompare(left.id);
}

function professionalPackTaskLineage(task: RuntimeTask | undefined, tasks: RuntimeTask[]): RuntimeTask[] {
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

function currentTaskRevision(task: RuntimeTask | undefined): number {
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

function withReviewDecisionDrafts(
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

function draftNeedsSourceReauthorization(workspace: PackWorkspaceDeclaration, input: PackWorkspaceInput, viewId: string): boolean {
  const view = workspace.views.find((candidate) => candidate.id === viewId);
  return Boolean(view?.controls.some((control) => {
    if (control.kind !== 'source-picker') return false;
    const value = getWorkspaceValue(input, control.path);
    return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && value !== '';
  }));
}

export const ProfessionalPackWorkspaceHost: React.FC<ProfessionalPackWorkspaceHostProps> = ({
  packId,
  active,
  initialTaskId,
  workspaceId,
}) => {
  const hostApi = useMemo(api, []);
  const mounted = useRef(true);
  const [activeDetails, setActiveDetails] = useState<ProfessionalPackActiveDetails | null>(null);
  const [activeLoadState, setActiveLoadState] = useState<LoadState>('loading');
  const [activeLoadError, setActiveLoadError] = useState('');
  const [historical, setHistorical] = useState<HistoricalDetailsState>({ originKey: '', details: null, loadState: 'loading', loadError: '' });
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>({ tasks: [], schedules: [], connections: [] });
  const [runtimeError, setRuntimeError] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState(initialTaskId ?? '');
  const pendingSelectedTaskId = useRef('');
  const pendingActionRequest = useRef<PendingProfessionalPackRequest | undefined>(undefined);
  const [sourceGrants, setSourceGrants] = useState<Readonly<Record<string, string[]>>>({});
  const [hostError, setHostError] = useState('');
  const [requestedViewId, setRequestedViewId] = useState<string | undefined>(undefined);
  const [draftViewId, setDraftViewId] = useState('');
  const [draftRestore, setDraftRestore] = useState<PackWorkspaceDraftRestore | undefined>(undefined);
  const [draftNotice, setDraftNotice] = useState('');
  const draftEdited = useRef(false);
  const draftRestoreMode = useRef<'task' | 'view'>('task');
  const draftClearRequested = useRef(false);
  const [draftEditVersion, setDraftEditVersion] = useState(0);
  const draftSaveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => {
    let disposed = false;
    setActiveDetails(null);
    setActiveLoadState('loading');
    setActiveLoadError('');
    setSelectedTaskId(initialTaskId ?? '');
    pendingSelectedTaskId.current = '';
    pendingActionRequest.current = undefined;
    setSourceGrants({});
    setHostError('');
    setRequestedViewId(undefined);
    void hostApi.professionalPackActive(packId).then((next) => {
      if (disposed) return;
      if (!next) {
        setActiveLoadState('missing');
        return;
      }
      const issue = compatibilityIssue(packId, next);
      setActiveDetails(next);
      setActiveLoadError(issue);
      setActiveLoadState(issue ? 'incompatible' : 'ready');
    }).catch((reason: unknown) => {
      if (disposed) return;
      const message = errorText(reason);
      setActiveLoadError(message);
      setActiveLoadState(/hostApiVersion|minHostVersion|schemaVersion|版本.*兼容|incompatible/i.test(message) ? 'incompatible' : 'error');
    });
    return () => { disposed = true; };
  }, [hostApi, packId, initialTaskId]);

  const refreshRuntime = useCallback(async (): Promise<void> => {
    try {
      const next = await hostApi.runtimeGetState();
      if (!mounted.current) return;
      setSnapshot(next);
      setRuntimeError('');
    } catch (reason) {
      if (mounted.current) setRuntimeError(`任务历史读取失败：${errorText(reason)}`);
    }
  }, [hostApi]);

  useEffect(() => {
    void refreshRuntime();
    const unsubscribe = hostApi.onRuntimeChanged((next) => {
      if (mounted.current) {
        setSnapshot(next);
        setRuntimeError('');
      }
    });
    return unsubscribe;
  }, [hostApi, refreshRuntime]);

  const tasks = useMemo(() => snapshot.tasks
    .filter((task) => task.kind === 'professional-pack' && task.origin?.packId === packId
      && (initialTaskId || !workspaceId || !task.workspaceId || task.workspaceId === workspaceId))
    .sort(compareTasks), [packId, initialTaskId, workspaceId, snapshot.tasks]);
  const selectedTask = selectedTaskId ? tasks.find((task) => task.id === selectedTaskId) : tasks[0];
  const selectedId = selectedTask?.id ?? selectedTaskId;
  const selectedOriginKey = professionalPackOriginKey(selectedTask?.origin);
  const historicalSelected = Boolean(selectedTask && historical.originKey === selectedOriginKey);
  const missingRequestedTask = Boolean(initialTaskId && !selectedTask);
  const details = selectedTask
    ? historicalSelected ? historical.details : null
    : missingRequestedTask ? null : activeDetails;
  const loadState: LoadState = missingRequestedTask ? 'task-missing' : selectedTask
    ? historicalSelected ? historical.loadState : 'loading'
    : activeLoadState;
  const loadError = selectedTask
    ? historicalSelected ? historical.loadError : ''
    : activeLoadError;

  useEffect(() => {
    let disposed = false;
    const taskOrigin = selectedTask?.origin;
    if (!selectedTask || !taskOrigin) return () => { disposed = true; };
    const originKey = professionalPackOriginKey(taskOrigin);
    setHistorical({ originKey, details: null, loadState: 'loading', loadError: '' });
    void hostApi.professionalPackDetails({ ...taskOrigin }).then((next) => {
      if (disposed) return;
      if (!next) {
        setHistorical({ originKey, details: null, loadState: 'missing', loadError: '' });
        return;
      }
      const issue = compatibilityIssue(packId, next)
        || (!sameProfessionalPackOrigin(next.origin, taskOrigin) ? '返回的职业包 origin 与所选历史任务不一致' : '');
      setHistorical({
        originKey,
        details: next,
        loadState: issue ? 'incompatible' : 'ready',
        loadError: issue,
      });
    }).catch((reason: unknown) => {
      if (disposed) return;
      const message = errorText(reason);
      setHistorical({
        originKey,
        details: null,
        loadState: /hostApiVersion|minHostVersion|schemaVersion|版本.*兼容|incompatible/i.test(message) ? 'incompatible' : 'error',
        loadError: message,
      });
    });
    return () => { disposed = true; };
  }, [hostApi, packId, selectedTask?.id, selectedOriginKey]);

  useEffect(() => {
    const pendingRequest = pendingActionRequest.current;
    const reconciled = pendingRequest ? tasks.find((task) => task.id === pendingRequest.taskId
      || taskMetadata(task)?.requestId === pendingRequest.request.requestId) : undefined;
    if (pendingRequest && reconciled) {
      pendingActionRequest.current = undefined;
      pendingSelectedTaskId.current = '';
      setSelectedTaskId(reconciled.id);
      return;
    }
    const pendingTaskId = pendingSelectedTaskId.current;
    if (!pendingTaskId || !tasks.some((task) => task.id === pendingTaskId)) return;
    pendingSelectedTaskId.current = '';
    setSelectedTaskId(pendingTaskId);
  }, [tasks]);

  useEffect(() => {
    setSourceGrants({});
    setHostError('');
    setRequestedViewId(undefined);
    setDraftRestore(undefined);
    setDraftNotice('');
    setDraftViewId('');
    draftRestoreMode.current = 'task';
    draftEdited.current = false;
    setDraftEditVersion(0);
  }, [packId, selectedId, workspaceId]);

  const selectedLineage = useMemo(() => professionalPackTaskLineage(selectedTask, tasks), [selectedTask, tasks]);
  const timeline = useMemo(() => professionalPackTimeline(selectedTask, tasks), [selectedTask, tasks]);
  const navigateAction = useCallback((action: PackUiAction) => {
    setRequestedViewId(action.viewId);
  }, []);
  const openReview = useCallback((taskId: string, reviewId: string) => {
    window.dispatchEvent(new CustomEvent('myagent-open-review', { detail: { packId, taskId, reviewId } }));
  }, [packId]);
  const initialInput = useMemo(() => {
    const inherited = selectedLineage.reduce<PackWorkspaceInput>((input, task) => ({
      ...input,
      ...professionalPackTaskInput(task),
    }), {});
    return withReviewDecisionDrafts(inherited, details?.manifest.workspace, selectedTask);
  }, [details, selectedLineage, selectedTask]);
  const restoredGrantIds = useMemo(() => [...new Set(selectedLineage.flatMap(professionalPackTaskGrantIds))], [selectedLineage]);
  const grantIds = useMemo(() => [...new Set([
    ...restoredGrantIds,
    ...Object.values(sourceGrants).flat(),
  ])], [restoredGrantIds, sourceGrants]);

  const chooseSources = useCallback(async (control: PackSourcePickerControl, _current: unknown, currentInput: PackWorkspaceInput): Promise<unknown> => {
    if (!active || loadState !== 'ready' || !details) return undefined;
    const selection = await hostApi.professionalPackChooseSources({
      packId,
      accept: [...control.accept],
      multiple: control.multiple ?? false,
      controlId: control.id,
      expectedOrigin: { ...(selectedTask?.origin ?? details.origin) },
    });
    if (!selection || !Array.isArray(selection.files) || !Array.isArray(selection.grantIds)) {
      throw new Error('职业包来源选择结果无效');
    }
    if (!selection.files.length) return undefined;
    setSourceGrants((current) => ({ ...current, [control.id]: stringIds(selection.grantIds) }));
    // Single-value controls are path drafts; multi-value controls retain the complete host file records.
    // Auto-populating source rows only records which files the user explicitly selected;
    // it never adopts any identified kind, so discovery confirmation still governs the draft.
    return {
      selection: control.multiple ? selection.files : selection.files[0].path,
      sourceRecords: sourceRecordsForSelection(details.manifest.workspace, currentInput, selection.files),
    };
  }, [active, details, hostApi, loadState, packId, selectedTask]);

  const discoverWorkbooks = useCallback(async (
    control: PackSourcePickerControl,
    files: ProfessionalPackSourceSelection['files'],
  ) => {
    if (!active || loadState !== 'ready' || !details) throw new Error('当前职业包不可执行工作簿发现');
    const discovery = details.manifest.workspace.sourceDiscovery;
    if (!discovery || discovery.sourceControlId !== control.id) throw new Error('工作簿发现未绑定签名来源控件');
    const selectedGrantIds = stringIds(sourceGrants[control.id]);
    if (!selectedGrantIds.length || !files.length) throw new Error('请先明确选择并授权 XLSX/CSV 文件');
    return hostApi.professionalPackDiscoverWorkbooks({
      packId,
      executionId: discovery.executionId,
      files,
      grantIds: selectedGrantIds,
      expectedOrigin: { ...(selectedTask?.origin ?? details.origin) },
    });
  }, [active, details, hostApi, loadState, packId, selectedTask, sourceGrants]);

  const runAction = useCallback(async (
    operation: PackWorkspaceOperation,
    input: PackWorkspaceInput,
    actionId: string,
  ): Promise<void> => {
    if (!active || loadState !== 'ready' || !details) return;
    const unavailableReason = professionalPackOperationUnavailableReason(selectedTask, operation);
    if (unavailableReason) throw new Error(unavailableReason);
    const executionId = executionIdForAction(details.manifest, operation, actionId);
    const requestWorkspaceId = operation === 'run' ? workspaceId : selectedTask?.workspaceId ?? workspaceId;
    const expectedOrigin = { ...(operation === 'run' ? details.origin : selectedTask?.origin ?? details.origin) };
    const fingerprint = canonicalJson({
      packId, executionId, actionId, operation, input, grantIds,
      ...(requestWorkspaceId ? { workspaceId: requestWorkspaceId } : {}),
      ...(operation !== 'run' && selectedTask ? { parentTaskId: selectedTask.id } : {}),
      expectedOrigin,
    });
    let pending = pendingActionRequest.current?.fingerprint === fingerprint ? pendingActionRequest.current : undefined;
    if (!pending) {
      const requestId = hostRequestId();
      const actionInput = withExecutionIdentifiers(
        input,
        operation,
        requestId,
        currentTaskRevision(selectedTask),
        details.manifest.workspace,
        selectedLineage[0],
        selectedTask,
        actionId,
      );
      pending = {
        fingerprint,
        request: {
          requestId,
          packId,
          executionId,
          actionId,
          operation,
          input: actionInput,
          grantIds,
          ...(requestWorkspaceId ? { workspaceId: requestWorkspaceId } : {}),
          ...(operation !== 'run' && selectedTask ? { parentTaskId: selectedTask.id } : {}),
          expectedOrigin,
        },
      };
      pendingActionRequest.current = { ...pending, draftKey: draftKey ?? undefined, draftScopeKey };
    }
    const response = await hostApi.professionalPackRun(pending.request);
    if (!response.ok) throw new Error(response.error || '职业包任务启动失败');
    pendingActionRequest.current = { ...pending, taskId: response.taskId };
    pendingSelectedTaskId.current = response.taskId;
    await refreshRuntime();
  }, [active, details, grantIds, hostApi, loadState, packId, refreshRuntime, selectedLineage, selectedTask, workspaceId]);

  const openArtifact = useCallback(async (path: string): Promise<void> => {
    try {
      const response = await hostApi.openLocalFile({ path });
      if (!response.ok) setHostError(response.error || '无法打开成果文件');
      else setHostError('');
    } catch (reason) {
      setHostError(`无法打开成果文件：${errorText(reason)}`);
    }
  }, [hostApi]);

  const running = selectedTask?.status === 'queued' || selectedTask?.status === 'running';
  const operationUnavailableReason = useCallback((operation: PackWorkspaceOperation) => (
    professionalPackOperationUnavailableReason(selectedTask, operation)
  ), [selectedTask]);
  const title = details?.manifest.rolePack.name || packId;
  const origin: ProfessionalPackOrigin | undefined = details?.origin;
  const resultOrigin = selectedTask?.origin ?? origin;
  const currentStep = selectedTask?.steps.find((step) => step.status === 'running') ?? selectedTask?.steps.at(-1);
  const visibleWorkspace = useMemo(() => details ? presentedWorkspace(details.manifest.workspace) : undefined, [details]);
  const effectiveDraftViewId = draftViewId || requestedViewId || visibleWorkspace?.views[0]?.id || '';
  const draftKey = useMemo<ProfessionalPackDraftKey | null>(() => {
    if (!details || !effectiveDraftViewId) return null;
    return {
      packId,
      origin: selectedTask?.origin ?? details.origin,
      ...(selectedTask?.workspaceId ?? workspaceId ? { workspaceId: selectedTask?.workspaceId ?? workspaceId } : {}),
      taskScope: selectedTask?.id ?? 'new',
      viewId: effectiveDraftViewId,
    };
  }, [details, effectiveDraftViewId, packId, selectedTask, workspaceId]);
  const draftScopeKey = useMemo(() => draftKey ? canonicalJson(draftKey) : '', [draftKey]);
  const draftKeyRef = useRef<ProfessionalPackDraftKey | null>(null);
  const draftScopeKeyRef = useRef('');
  if (draftKey) {
    draftKeyRef.current = draftKey;
    draftScopeKeyRef.current = draftScopeKey;
  }
  const initialInputRef = useRef(initialInput);
  initialInputRef.current = initialInput;

  useEffect(() => {
    if (!draftKey) return;
    let disposed = false;
    draftEdited.current = false;
    setDraftEditVersion(0);
    setDraftRestore(undefined);
    setDraftNotice('');
    void hostApi.professionalPackDraftGet(draftKey).then((snapshot) => {
      if (disposed || draftEdited.current) return;
      if (snapshot) {
        const reauthorize = visibleWorkspace ? draftNeedsSourceReauthorization(visibleWorkspace, snapshot.payload.input, draftKey.viewId) : false;
        setDraftRestore({ key: draftScopeKey, viewId: draftKey.viewId, mode: draftRestoreMode.current, input: snapshot.payload.input, jsonDrafts: snapshot.payload.jsonDrafts, restored: true, reauthorize });
        if (reauthorize) setDraftNotice('已恢复加密草稿；新选择的来源需重新选择授权，未自动恢复 grantIds。');
      } else {
        setDraftRestore({ key: draftScopeKey, viewId: draftKey.viewId, mode: draftRestoreMode.current, input: initialInputRef.current, jsonDrafts: {}, restored: false, reauthorize: false });
      }
    }).catch((reason: unknown) => {
      if (disposed || draftEdited.current) return;
      setDraftRestore({ key: draftScopeKey, viewId: draftKey.viewId, mode: draftRestoreMode.current, input: initialInputRef.current, jsonDrafts: {}, restored: false, reauthorize: false });
      setHostError(`草稿恢复失败：${errorText(reason)}`);
    });
    return () => { disposed = true; };
  }, [draftScopeKey, hostApi]);

  const changeDraft = useCallback((payload: ProfessionalPackDraftPayload, options: { flush: boolean }): void => {
    if (!draftKey || draftClearRequested.current) return;
    draftEdited.current = true;
    setDraftEditVersion((current) => current + 1);
    const save = async (): Promise<void> => {
      try {
        const result = await hostApi.professionalPackDraftSave({ ...draftKey, payload });
        if (!result.ok && mounted.current) setHostError(`草稿保存失败：${result.error}`);
      } catch (reason) {
        if (mounted.current) setHostError(`草稿保存失败：${errorText(reason)}`);
      }
    };
    if (options.flush) {
      clearTimeout(draftSaveTimers.current.get(draftScopeKey));
      draftSaveTimers.current.delete(draftScopeKey);
      void save();
      return;
    }
    clearTimeout(draftSaveTimers.current.get(draftScopeKey));
    draftSaveTimers.current.set(draftScopeKey, setTimeout(() => {
      draftSaveTimers.current.delete(draftScopeKey);
      void save();
    }, 300));
  }, [draftKey, draftScopeKey, hostApi]);

  const clearDraft = useCallback((): void => {
    const key = pendingActionRequest.current?.draftKey ?? draftKeyRef.current;
    const scopeKey = pendingActionRequest.current?.draftScopeKey ?? draftScopeKeyRef.current;
    draftClearRequested.current = true;
    setTimeout(() => { draftClearRequested.current = false; }, 0);
    if (!key) return;
    clearTimeout(draftSaveTimers.current.get(scopeKey));
    draftSaveTimers.current.delete(scopeKey);
    setDraftRestore(undefined);
    setDraftNotice('');
    setDraftEditVersion(0);
    void hostApi.professionalPackDraftClear(key).then((result) => {
      if (!result.ok && mounted.current) setHostError(`草稿清理失败：${result.error}`);
    }).catch((reason: unknown) => {
      if (mounted.current) setHostError(`草稿清理失败：${errorText(reason)}`);
    });
  }, [hostApi]);

  const changeDraftView = useCallback((viewId: string): void => {
    draftRestoreMode.current = 'view';
    setDraftViewId(viewId);
  }, []);

  return <section className="space-y-4" data-testid="professional-pack-workspace-host" aria-label={`${title}工作区`}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-slate-100"><FiPackage className="text-cyan-700 dark:text-cyan-400" />{title}</h2>
        <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">{origin ? selectedTask ? `任务声明 v${origin.version}` : `新任务使用 v${origin.version}` : `职业包 ${packId}`}{selectedTask && resultOrigin ? ` · 当前结果 v${resultOrigin.version} / revision ${currentTaskRevision(selectedTask) || 1}` : ''}{currentStep ? ` · ${currentStep.title}` : ''}</p>
      </div>
      <label className="text-[11px] font-medium text-stone-600 dark:text-slate-400">当前任务
        <select aria-label="职业包历史任务" className={controlClass} value={selectedId} onChange={(event) => setSelectedTaskId(event.target.value)}>
          {!tasks.length ? <option value="">暂无历史任务</option> : null}
          {missingRequestedTask ? <option value={selectedTaskId}>指定任务不可用</option> : null}
          {tasks.map((task) => <option key={task.id} value={task.id}>{task.title} · {STATUS_LABELS[task.status]} · {new Date(task.updatedAt).toLocaleString()}</option>)}
        </select>
      </label>
    </header>

    {initialTaskId && !selectedTask ? <p role="alert" className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">指定任务不存在、已不可用或不属于当前职业包；没有自动切换到其他任务。</p> : null}
    {runtimeError ? <p role="alert" className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{runtimeError}</p> : null}
    {hostError ? <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{hostError}</p> : null}
    {draftNotice ? <p role="note" className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{draftNotice}</p> : null}
    {selectedTask?.error ? <p role="alert" className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">当前任务：{selectedTask.error}</p> : null}

    {loadState === 'loading' ? <p role="status" className="rounded-xl border border-stone-200 p-4 text-xs text-stone-500 dark:border-slate-700">正在读取已验证的职业包版本…</p> : null}
    {loadState === 'missing' ? <div role="status" className="rounded-xl border border-dashed border-stone-300 p-5 text-xs text-stone-600 dark:border-slate-700 dark:text-slate-300">
      <h3 className="font-semibold">{selectedTask ? '未找到任务对应的职业包版本' : '未找到可用的职业包'}</h3><p className="mt-1">{selectedTask ? `职业包 ${packId}@${selectedTask.origin?.version ?? '未知版本'} 的原始安装已不可用，未改用活动版本。` : `职业包 ${packId} 没有已安装并验证的活动版本，请先在职业包目录中安装或启用。`}</p>
    </div> : null}
    {loadState === 'incompatible' ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
      <h3 className="flex items-center gap-2 font-semibold"><FiAlertTriangle />职业包版本不兼容</h3><p className="mt-1">{loadError || '当前职业包声明不受此宿主支持'}。已阻止执行，请安装兼容版本。</p>
    </div> : null}
    {loadState === 'error' ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
      <h3 className="flex items-center gap-2 font-semibold"><FiAlertTriangle />职业包读取失败</h3><p className="mt-1">{loadError}</p>
    </div> : null}

    {loadState === 'ready' && details && visibleWorkspace ? <>
      <PackTaskTimeline
        nodes={timeline}
        selectedTaskId={selectedId}
        actions={details.manifest.workspace.actions}
        onSelectTask={setSelectedTaskId}
        onNavigateAction={navigateAction}
        onOpenReview={openReview}
      />
      <PackRevisionComparison nodes={timeline} />
      <DeclarativePackWorkspace
      key={`${packId}:${workspaceId ?? ''}:${selectedId || 'new'}:${resultOrigin?.releaseDigest ?? details.origin.releaseDigest}`}
      declaration={visibleWorkspace}
      active={active}
      initialInput={initialInput}
      requestedViewId={requestedViewId}
      running={running}
      operationUnavailableReason={operationUnavailableReason}
      result={selectedTask?.result}
      onAction={runAction}
      onChooseSources={chooseSources}
      onDiscoverWorkbooks={discoverWorkbooks}
      onOpenArtifact={openArtifact}
      draftRestore={draftRestore}
      draftEditVersion={draftEditVersion}
      onDraftChange={changeDraft}
      onDraftClear={clearDraft}
      onViewChange={changeDraftView}
    />
    </> : null}
  </section>;
};

export default ProfessionalPackWorkspaceHost;
