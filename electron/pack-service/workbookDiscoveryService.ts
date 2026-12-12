import { randomUUID } from 'node:crypto';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import type {
  ProfessionalPackDiscoverWorkbooksInput,
  ProfessionalPackWorkbookCandidate,
  ProfessionalPackWorkbookRejectedSource,
  ProfessionalPackWorkbookDiscoveryResult,
} from '../../src/features/packs/api';
import type {
  PackExecutionDeclaration,
  ProfessionalPackOrigin,
} from '../../src/features/packs/types';
import type { PackCapabilityBroker, PackQuickJSExecutor } from '../pack-execution';
import { executePackEngine } from '../pack-runtime';
import { ProfessionalPackServiceError } from './errors';
import type { CheckProfessionalPackEntitlement, ProfessionalPackRepositoryReader } from './types';

const textDecoder = new TextDecoder('utf-8', { fatal: true });
const REQUEST_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const CELL_RANGE = /^[A-Z]{1,3}[1-9]\d*:[A-Z]{1,3}[1-9]\d*$/i;

export interface ProfessionalPackWorkbookDiscoveryServiceOptions {
  repository: ProfessionalPackRepositoryReader;
  checkEntitlement: CheckProfessionalPackEntitlement;
  capabilityBroker: PackCapabilityBroker;
  /** Required when requests carry grantIds; scoped per capability like the task flow. */
  capabilityGrants?: import('../pack-host').CapabilityGrantStore;
  quickJSExecutor?: PackQuickJSExecutor;
  createRequestId?: () => string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function text(value: unknown, label: string, maxLength = 4096): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) {
    throw new Error(`职业包识别输出的${label}无效`);
  }
  return value;
}

function candidate(value: unknown): ProfessionalPackWorkbookCandidate {
  if (!isRecord(value) || !Number.isSafeInteger(value.discoverySize) || Number(value.discoverySize) <= 0
    || typeof value.discoverySha256 !== 'string' || !SHA256.test(value.discoverySha256)
    || typeof value.hasHeader !== 'boolean' || !Number.isSafeInteger(value.headerRow) || Number(value.headerRow) < 0
    || !Array.isArray(value.headers) || value.headers.length > 100
    || value.headers.some((header) => typeof header !== 'string' || header.length > 512)
    || !(value.kind === null || typeof value.kind === 'string')
    || typeof value.confidence !== 'number' || !Number.isFinite(value.confidence) || value.confidence < 0 || value.confidence > 1
    || !Array.isArray(value.missingFields) || value.missingFields.some((field) => typeof field !== 'string')
    || value.verification !== 'unverified' || value.requiresConfirmation !== true
    || !isRecord(value.mapping) || !isRecord(value.mapping.columns)) {
    throw new Error('职业包识别输出的候选结构或验真边界无效');
  }
  const range = text(value.range, '范围', 64).toUpperCase();
  if (!CELL_RANGE.test(range)) throw new Error('职业包识别输出的范围无效');
  const columns = Object.fromEntries(Object.entries(value.mapping.columns).map(([field, column]) => {
    if (typeof column !== 'string' || !/^[A-Z]{1,3}$/i.test(column)) throw new Error('职业包识别输出的列映射无效');
    return [field, column.toUpperCase()];
  }));
  return {
    candidateId: text(value.candidateId, '候选 ID', 128),
    sourceId: text(value.sourceId, '来源 ID', 80),
    fileId: text(value.fileId, '文件 ID', 128),
    path: text(value.path, '来源路径'),
    fileName: text(value.fileName, '文件名', 512),
    discoverySize: Number(value.discoverySize),
    discoverySha256: value.discoverySha256,
    sheet: text(value.sheet, 'Sheet', 128),
    range,
    hasHeader: value.hasHeader,
    headerRow: Number(value.headerRow),
    headers: [...value.headers] as string[],
    kind: value.kind as string | null,
    confidence: value.confidence,
    mapping: { columns },
    missingFields: [...value.missingFields] as string[],
    reason: text(value.reason, '识别理由', 2000),
    verification: 'unverified',
    requiresConfirmation: true,
  };
}

const REJECTION_CODES = new Set(['unrecognized', 'ambiguous', 'missing-fields', 'duplicate-file']);

function rejectedSource(value: unknown): ProfessionalPackWorkbookRejectedSource {
  if (!isRecord(value) || typeof value.code !== 'string' || !REJECTION_CODES.has(value.code)
    || !Number.isSafeInteger(value.discoverySize) || Number(value.discoverySize) <= 0
    || typeof value.discoverySha256 !== 'string' || !SHA256.test(value.discoverySha256)
    || (value.kind !== null && typeof value.kind !== 'string')
    || !Array.isArray(value.missingFields) || value.missingFields.some((field) => typeof field !== 'string')) {
    throw new Error('职业包识别输出的排除项结构无效');
  }
  const code = value.code as ProfessionalPackWorkbookRejectedSource['code'];
  const fileLevel = code === 'duplicate-file';
  if (fileLevel && (value.sheet !== undefined || value.range !== undefined || typeof value.duplicateOfFileId !== 'string')) {
    throw new Error('重复文件排除项必须仅含文件身份和首份文件引用');
  }
  if (!fileLevel && (value.duplicateOfFileId !== undefined
    || typeof value.sheet !== 'string' || typeof value.range !== 'string' || !CELL_RANGE.test(value.range))) {
    throw new Error('Sheet 排除项必须包含有效范围且不得引用重复文件');
  }
  return {
    rejectionId: text(value.rejectionId, '排除 ID', 128),
    code,
    fileId: text(value.fileId, '文件 ID', 128),
    path: text(value.path, '来源路径'),
    fileName: text(value.fileName, '文件名', 512),
    discoverySize: Number(value.discoverySize),
    discoverySha256: value.discoverySha256,
    ...(fileLevel ? {} : { sheet: text(value.sheet, 'Sheet', 128), range: String(value.range).toUpperCase() }),
    kind: value.kind as string | null,
    missingFields: [...value.missingFields] as string[],
    ...(fileLevel ? { duplicateOfFileId: text(value.duplicateOfFileId, '首份文件 ID', 128) } : {}),
    reason: text(value.reason, '排除理由', 2000),
  };
}

function discoverySteps(declaration: PackExecutionDeclaration): [PackExecutionDeclaration['steps'][0], PackExecutionDeclaration['steps'][0]] {
  if (declaration.operation !== 'run' || declaration.purpose !== 'preflight' || declaration.steps.length !== 2) {
    throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', '工作簿发现必须使用签名声明的两步预检 execution');
  }
  const [discover, identify] = declaration.steps;
  if (discover.kind !== 'capability' || discover.capabilityId !== 'workbook.discover'
    || canonicalJson(discover.input) !== canonicalJson({ kind: 'reference', source: 'input', path: '$' })
    || identify.kind !== 'engine' || identify.operation !== 'run'
    || canonicalJson(identify.input) !== canonicalJson({ kind: 'step', stepId: discover.id, path: '$' })) {
    throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', '工作簿发现 execution 的能力、引擎或数据流声明不安全');
  }
  return [discover, identify];
}

/** One-shot host orchestration for a signed two-step discovery declaration. */
export class ProfessionalPackWorkbookDiscoveryService {
  constructor(private readonly options: ProfessionalPackWorkbookDiscoveryServiceOptions) {}

  async discover(input: ProfessionalPackDiscoverWorkbooksInput): Promise<ProfessionalPackWorkbookDiscoveryResult> {
    if (!isRecord(input) || typeof input.packId !== 'string' || !REQUEST_ID.test(input.packId)
      || typeof input.executionId !== 'string' || !REQUEST_ID.test(input.executionId)
      || !Array.isArray(input.files) || !input.files.length || input.files.length > 64
      || !Array.isArray(input.grantIds) || !input.grantIds.length || input.grantIds.length > 128
      || input.grantIds.some((id) => typeof id !== 'string' || !REQUEST_ID.test(id))
      || new Set(input.grantIds).size !== input.grantIds.length) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '工作簿发现请求的文件、授权或 execution 无效');
    }
    const expectedOrigin = input.expectedOrigin;
    if (expectedOrigin && (!isRecord(expectedOrigin) || expectedOrigin.packId !== input.packId)) {
      throw new ProfessionalPackServiceError('INVALID_INPUT', '工作簿发现 expectedOrigin 与职业包不一致');
    }
    const release = expectedOrigin
      ? await this.options.repository.readInstalledRelease(expectedOrigin)
      : await this.options.repository.readUsableActive(input.packId);
    if (!release || (expectedOrigin && canonicalJson(release.origin) !== canonicalJson(expectedOrigin))) {
      throw new ProfessionalPackServiceError('ACTIVE_RELEASE_MISMATCH', '工作簿发现所需职业包版本已不可用');
    }
    await this.options.checkEntitlement(input.packId);
    const declaration = release.manifest.executions.find((item) => item.id === input.executionId);
    if (!declaration) throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', '工作簿发现 execution 不在签名包白名单内');
    const [discoverStep, identifyStep] = discoverySteps(declaration);
    if (!release.manifest.capabilities.some((item) => item.id === 'workbook.discover' && item.apiVersion === '1.0.0' && item.permission === 'files.read')) {
      throw new ProfessionalPackServiceError('EXECUTION_NOT_ALLOWED', '签名包未声明只读 workbook.discover 能力');
    }
    const file = release.files.find((item) => item.path === release.manifest.runtime.entry);
    if (!file) throw new ProfessionalPackServiceError('ACTIVE_RELEASE_NOT_FOUND', '职业包识别入口缺失');
    let code: string;
    try { code = textDecoder.decode(file.data); }
    catch (error) { throw new ProfessionalPackServiceError('ACTIVE_RELEASE_NOT_FOUND', '职业包识别入口不是有效 UTF-8', error); }

    const requestId = (this.options.createRequestId ?? (() => `discovery-${randomUUID()}`))();
    if (!REQUEST_ID.test(requestId)) throw new Error('宿主工作簿发现 requestId 无效');
    const sources = input.files.map((selected, index) => {
      if (!selected || typeof selected.path !== 'string' || !selected.path.trim()) {
        throw new ProfessionalPackServiceError('INVALID_INPUT', '工作簿发现文件缺少授权路径');
      }
      return { id: `SOURCE-FILE-${index + 1}`, path: selected.path };
    });
    const origin: ProfessionalPackOrigin = { ...release.origin };
    // Scope source grants to the discovery capability exactly like the task flow does,
    // so the broker never rejects a multi-capability grant set as a count mismatch.
    let grantIds = [...input.grantIds];
    if (this.options.capabilityGrants) {
      const allowed = new Set(input.grantIds);
      const all = await this.options.capabilityGrants.list();
      const originGrants = all.filter((grant) => grant.packId === origin.packId
        && grant.releaseDigest === origin.releaseDigest);
      const bound = originGrants.filter((grant) => grant.capabilityId === 'workbook.discover');
      const selectedSources = bound.filter((grant) => grant.sourcePaths && allowed.has(grant.id));
      if (bound.some((grant) => grant.sourcePaths) && !selectedSources.length) {
        throw Object.assign(new Error('来源授权不属于此工作簿发现选择的 grantIds'), { code: 'GRANT_NOT_FOUND' });
      }
      grantIds = [...new Set([
        ...bound.filter((grant) => !grant.sourcePaths).map((grant) => grant.id),
        ...selectedSources.map((grant) => grant.id),
      ])];
    }
    const discovered = await this.options.capabilityBroker.execute({
      origin,
      executionId: requestId,
      declarationId: declaration.id,
      stepId: discoverStep.id,
      operation: 'run',
      executionPurpose: 'preflight',
      call: {
        capabilityId: 'workbook.discover', apiVersion: '1.0.0',
        input: { requestId, sources },
      },
      stepOutputs: {},
      idempotencyKey: `professional-pack:discovery:${requestId}`,
      grantIds,
      signal: new AbortController().signal,
    });
    if (!isRecord(discovered) || discovered.requestId !== requestId || !Array.isArray(discovered.files)) {
      throw new Error('宿主工作簿发现回执无效');
    }
    const engine = await (this.options.quickJSExecutor ?? executePackEngine)({
      code,
      manifest: release.manifest,
      invocation: {
        origin,
        operation: 'run',
        input: { ...discovered, operation: 'run', revision: 1, action: identifyStep.id },
      },
      signal: new AbortController().signal,
    });
    if (engine.checkpoint !== undefined || !isRecord(engine.output)
      || engine.output.schemaVersion !== 1 || engine.output.currentStep !== 'source-discovery'
      || engine.output.discoveryOnly !== true || engine.output.requestId !== requestId
      || !Array.isArray(engine.output.candidates) || engine.output.candidates.length > 256
      || (engine.output.rejectedSources !== undefined && !Array.isArray(engine.output.rejectedSources))
      || (Array.isArray(engine.output.rejectedSources) && engine.output.rejectedSources.length > 319)) {
      throw new Error('职业包识别产生了非预期 checkpoint 或输出');
    }
    return {
      requestId,
      boundary: text(engine.output.boundary, '边界说明', 2000),
      candidates: engine.output.candidates.map(candidate),
      rejectedSources: (Array.isArray(engine.output.rejectedSources) ? engine.output.rejectedSources : []).map(rejectedSource),
      warnings: Array.isArray(engine.warnings) ? engine.warnings.filter((item): item is string => typeof item === 'string') : [],
    };
  }
}
