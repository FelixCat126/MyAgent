import type { RuntimeTask } from '../runtime/api';
import type {
  IpDeliveryResult,
  IpMaterialSourceInput,
  IpReviewKind,
  IpReviewResult,
  IpReviewRunInput,
} from './api';
import type {
  ClaimNormalization,
  IpEvidenceDate,
  IpEvidenceEventKind,
  IpSourceQuality,
  IpSourceRef,
  IpTimelineEntry,
  ManualClaimLocation,
  PatentClaimChartInput,
  PatentClaimKind,
  TrademarkSign,
} from './types';

export const IP_UI = {
  control: 'mt-1 w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 outline-none focus:border-cyan-600 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100',
  button: 'inline-flex items-center justify-center rounded-md border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800',
  primaryButton: 'inline-flex items-center justify-center rounded-md bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-800 dark:hover:bg-cyan-700',
  panel: 'rounded-lg border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/40',
} as const;

export const WORKFLOWS: readonly { id: IpReviewKind; label: string }[] = [
  { id: 'patent', label: '专利权利要求' },
  { id: 'trademark', label: '商标材料' },
  { id: 'work', label: '作品时间线' },
];

export const QUALITY_LABELS: Record<IpSourceQuality, string> = {
  original: '原件（用户确认）',
  'verified-copy': '已核验副本',
  'unverified-copy': '未核验副本',
  ocr: 'OCR 文本来源',
  manual: '人工整理来源',
  unknown: '质量未确认',
};

export const EVENT_KIND_LABELS: Record<IpEvidenceEventKind, string> = {
  'creation-claim': '创作时间主张',
  fixation: '固定/存证',
  publication: '发表/公开',
  registration: '登记',
  license: '许可记录',
  capture: '捕获/取证',
  record: '其他记录',
};

export const TASK_STATUS_LABELS: Record<RuntimeTask['status'], string> = {
  queued: '排队中',
  running: '运行中',
  awaiting_action: '待处理授权',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
};

export interface SourceDraft {
  sourceId: string;
  path: string;
  name: string;
  mimeType: string;
  quality: IpSourceQuality;
  locator: string;
  ocr: boolean;
  truncated: boolean;
}

export interface ClaimDraft {
  id: string;
  claimNumber: string;
  text: string;
  kind: PatentClaimKind;
  references: string;
  sourceId: string;
  locator: string;
  revision: number;
}

export interface ComparisonDraft {
  id: string;
  text: string;
  sourceId: string;
  locator: string;
  revision: number;
}

export interface ManualLocationDraft {
  elementId: string;
  claimId: string;
  materialId: string;
  claimRevision: number;
  materialRevision: number;
  excerpt: string;
  locator: string;
  reason: string;
  confirmed: boolean;
}

export interface PatentDraft {
  patentId: string;
  selectedClaimId: string;
  selectionConfirmed: boolean;
  normalization: ClaimNormalization;
  claims: ClaimDraft[];
  materials: ComparisonDraft[];
  manualLocations: ManualLocationDraft[];
}

export interface GoodsDraft {
  id: string;
  description: string;
  classNumber: string;
  classificationVersion: string;
  subclass: string;
  sourceId: string;
  locator: string;
}

export interface TrademarkSideDraft {
  id: string;
  text: string;
  sourceId: string;
  locator: string;
  imageSourceId: string;
  imageLocator: string;
  goods: GoodsDraft[];
}

export interface WorkEventDraft {
  id: string;
  kind: '' | IpEvidenceEventKind;
  occurredAt: string;
  capturedAt: string;
  recordedAt: string;
  assertionKey: string;
  description: string;
  sourceId: string;
  locator: string;
}

export interface WorkDraft {
  workId: string;
  events: WorkEventDraft[];
}

export const initialPatent = (): PatentDraft => ({
  patentId: '',
  selectedClaimId: '',
  selectionConfirmed: false,
  normalization: 'none',
  claims: [{ id: 'claim-1', claimNumber: '', text: '', kind: 'independent', references: '', sourceId: '', locator: '', revision: 1 }],
  materials: [{ id: 'material-1', text: '', sourceId: '', locator: '', revision: 1 }],
  manualLocations: [],
});

export const initialGoods = (side: 'left' | 'right'): GoodsDraft => ({
  id: `${side}-goods-1`, description: '', classNumber: '', classificationVersion: '', subclass: '', sourceId: '', locator: '',
});

export const initialTrademarkSide = (side: 'left' | 'right'): TrademarkSideDraft => ({
  id: `${side}-sign`, text: '', sourceId: '', locator: '', imageSourceId: '', imageLocator: '', goods: [initialGoods(side)],
});

export const initialWork = (): WorkDraft => ({
  workId: '',
  events: [{
    id: 'event-1', kind: '', occurredAt: '', capturedAt: '', recordedAt: '', assertionKey: '', description: '', sourceId: '', locator: '',
  }],
});

export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function mimeForPath(path: string): string {
  const extension = fileName(path).split('.').pop()?.toLowerCase();
  if (extension === 'png') return 'image/png';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (extension === 'txt' || extension === 'md') return 'text/plain';
  return 'application/octet-stream';
}

export function nextId(items: readonly { id: string }[], prefix: string): string {
  let index = items.length + 1;
  while (items.some((item) => item.id === `${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

function sourceRef(source: SourceDraft, locator: string): IpSourceRef {
  const specificLocator = locator.trim() || source.locator.trim();
  return {
    id: source.sourceId,
    quality: source.quality,
    title: source.name,
    ...(specificLocator ? { locator: specificLocator } : {}),
    mimeType: source.mimeType,
    ocr: source.ocr,
    truncated: source.truncated,
  };
}

function materialInput(source: SourceDraft): IpMaterialSourceInput {
  return {
    sourceId: source.sourceId,
    path: source.path,
    name: source.name,
    mimeType: source.mimeType,
    ocr: source.ocr,
    truncated: source.truncated,
    ...(source.ocr ? { warnings: [{ code: 'ocr' as const, message: '用户标记此来源包含 OCR，需对照原件复核。' }] } : {}),
  };
}

function requireSource(sources: readonly SourceDraft[], sourceId: string, label: string): SourceDraft {
  if (!sourceId) throw new Error(`请为${label}绑定真实来源文件`);
  const source = sources.find((item) => item.sourceId === sourceId);
  if (!source) throw new Error(`${label}绑定的来源已不存在，请重新选择`);
  return source;
}

function usedMaterials(sources: readonly SourceDraft[], ids: ReadonlySet<string>): IpMaterialSourceInput[] {
  if (!ids.size) throw new Error('请添加真实来源文件，并在结构化字段中至少绑定一项 sourceId');
  return [...ids].map((id) => {
    const source = sources.find((item) => item.sourceId === id);
    if (!source) throw new Error(`来源 ${id} 已不存在，请重新绑定`);
    return materialInput(source);
  });
}

export function buildPatentRequest(
  draft: PatentDraft,
  title: string,
  sources: readonly SourceDraft[],
  workspaceId?: string,
): IpReviewRunInput {
  if (!title.trim()) throw new Error('请填写核查标题');
  if (!draft.patentId.trim()) throw new Error('请填写专利标识/申请号');
  if (!draft.selectedClaimId) throw new Error('请明确选择一项独立权利要求；系统不会自动选择');
  const selected = draft.claims.find((claim) => claim.id === draft.selectedClaimId);
  if (!selected || selected.kind !== 'independent') throw new Error('本次对照对象必须是一项独立权利要求');
  if (!draft.selectionConfirmed) throw new Error('请确认所选独立权利要求的全文、类型和当前表单版本');
  if (!draft.claims.length) throw new Error('请至少填写一项权利要求');
  if (!draft.materials.length) throw new Error('请至少填写一项结构化对照材料');
  const sourceIds = new Set<string>();
  const claims = draft.claims.map((claim) => {
    if (!claim.claimNumber.trim() || !claim.text.trim()) throw new Error(`请完整填写权利要求 ${claim.id} 的编号和全文`);
    const source = requireSource(sources, claim.sourceId, `权利要求 ${claim.claimNumber}`);
    sourceIds.add(source.sourceId);
    return {
      id: claim.id,
      patentId: draft.patentId.trim(),
      claimNumber: claim.claimNumber.trim(),
      text: claim.text,
      kind: claim.kind,
      ...(claim.references.trim() ? { references: claim.references.split(/[,，\s]+/u).map((item) => item.trim()).filter(Boolean) } : {}),
      source: sourceRef(source, claim.locator),
      revision: claim.revision,
      ...(claim.id === draft.selectedClaimId ? { confirmation: { status: 'confirmed' as const, subjectRevision: claim.revision } } : {}),
    };
  });
  const materials = draft.materials.map((material) => {
    if (!material.text.trim()) throw new Error(`请填写对照材料 ${material.id} 的结构化文本`);
    const source = requireSource(sources, material.sourceId, `对照材料 ${material.id}`);
    sourceIds.add(source.sourceId);
    return {
      id: material.id,
      text: material.text,
      source: sourceRef(source, material.locator),
      revision: material.revision,
    };
  });
  const manualLocations: ManualClaimLocation[] = draft.manualLocations.map((location) => {
    const claim = claims.find((item) => item.id === location.claimId);
    const material = materials.find((item) => item.id === location.materialId);
    if (!claim || claim.id !== draft.selectedClaimId) throw new Error('人工定位必须对应当前明确选择的独立权利要求');
    if (!material) throw new Error('人工定位必须明确选择当前对照材料 materialId');
    if (!location.elementId.startsWith(`${claim.id}:element:`)) throw new Error('人工定位候选要素与所选权利要求不一致');
    if (location.claimRevision !== claim.revision || location.materialRevision !== material.revision) {
      throw new Error('权利要求或对照材料已变化，请基于最新 revision 重新确认人工定位');
    }
    if (!location.excerpt.trim() || !material.text.includes(location.excerpt)) {
      throw new Error('人工定位摘录必须与所选材料原文完全一致，不得自动改写');
    }
    if (!location.locator.trim() || !location.reason.trim()) throw new Error('请填写人工定位 locator 和确认理由');
    if (!location.confirmed) throw new Error('请明确确认人工定位与当前 claim/material revision');
    return {
      elementId: location.elementId,
      materialId: material.id,
      claimRevision: claim.revision,
      materialRevision: material.revision,
      excerpt: location.excerpt,
      source: { ...material.source, locator: location.locator.trim() },
      confirmation: {
        status: 'confirmed',
        subjectRevision: claim.revision,
        note: location.reason.trim(),
      },
    };
  });
  return {
    title: title.trim(),
    kind: 'patent',
    ...(workspaceId ? { workspaceId } : {}),
    sources: usedMaterials(sources, sourceIds),
    input: {
      patentId: draft.patentId.trim(),
      claims,
      selectedClaimId: draft.selectedClaimId,
      materials,
      normalization: draft.normalization,
      ...(manualLocations.length ? { manualLocations } : {}),
    },
  };
}

export function patentDraftFromReview(review: IpReviewResult): { draft: PatentDraft; sources: SourceDraft[] } {
  const input = review.input as PatentClaimChartInput;
  const sources = review.sources.map((material) => {
    const structuredSource = review.qa.sources.find((source) => source.id === material.sourceId);
    return {
      sourceId: material.sourceId,
      path: material.originalPath || material.path,
      name: material.name,
      mimeType: material.mimeType,
      quality: structuredSource?.quality ?? 'unknown',
      locator: '',
      ocr: material.ocr,
      truncated: material.truncated,
    };
  });
  const selected = input.claims.find((claim) => claim.id === input.selectedClaimId);
  const draft: PatentDraft = {
    patentId: input.patentId,
    selectedClaimId: input.selectedClaimId ?? '',
    selectionConfirmed: selected?.confirmation?.status === 'confirmed'
      && selected.confirmation.subjectRevision === selected.revision,
    normalization: input.normalization ?? 'none',
    claims: input.claims.map((claim) => ({
      id: claim.id,
      claimNumber: claim.claimNumber,
      text: claim.text,
      kind: claim.kind,
      references: (claim.references ?? []).join(', '),
      sourceId: claim.source.id,
      locator: claim.source.locator ?? '',
      revision: claim.revision,
    })),
    materials: input.materials.map((material) => ({
      id: material.id,
      text: material.text,
      sourceId: material.source.id,
      locator: material.source.locator ?? '',
      revision: material.revision,
    })),
    manualLocations: (input.manualLocations ?? []).map((location) => ({
      elementId: location.elementId,
      claimId: input.claims.find((claim) => location.elementId.startsWith(`${claim.id}:element:`))?.id ?? '',
      materialId: location.materialId,
      claimRevision: location.claimRevision,
      materialRevision: location.materialRevision,
      excerpt: location.excerpt,
      locator: location.source.locator ?? '',
      reason: location.confirmation.note ?? '',
      confirmed: location.confirmation.status === 'confirmed'
        && location.confirmation.subjectRevision === location.claimRevision,
    })),
  };
  return { draft, sources };
}

function buildTrademarkSide(
  side: 'left' | 'right',
  draft: TrademarkSideDraft,
  sources: readonly SourceDraft[],
  sourceIds: Set<string>,
): TrademarkSign {
  const sideLabel = side === 'left' ? '左侧商标' : '右侧商标';
  const signSources: IpSourceRef[] = [];
  if (draft.text.trim()) {
    const source = requireSource(sources, draft.sourceId, `${sideLabel}文字`);
    sourceIds.add(source.sourceId);
    signSources.push(sourceRef(source, draft.locator));
  }
  if (!draft.goods.length) throw new Error(`请为${sideLabel}至少填写一项商品/服务`);
  const goods = draft.goods.map((item) => {
    const classNumber = Number(item.classNumber);
    if (!item.description.trim()) throw new Error(`请填写${sideLabel}商品/服务描述`);
    if (!Number.isInteger(classNumber) || classNumber < 1 || classNumber > 45) throw new Error(`${sideLabel}类别必须是 1 至 45 的整数`);
    if (!item.classificationVersion.trim()) throw new Error(`请填写${sideLabel}第 ${classNumber} 类的分类版本，系统不会自动补全`);
    const source = requireSource(sources, item.sourceId, `${sideLabel}商品/服务`);
    sourceIds.add(source.sourceId);
    const ref = sourceRef(source, item.locator);
    return {
      id: item.id,
      description: item.description,
      classNumber,
      classificationVersion: item.classificationVersion.trim(),
      ...(item.subclass.trim() ? { subclass: item.subclass.trim() } : {}),
      sources: [ref],
    };
  });
  let image: TrademarkSign['image'];
  if (draft.imageSourceId) {
    const source = requireSource(sources, draft.imageSourceId, `${sideLabel}图样`);
    if (source.mimeType !== 'image/png' && source.mimeType !== 'image/jpeg') {
      throw new Error(`${sideLabel}图样必须绑定真实 PNG 或 JPEG 文件，DOCX/PDF 不能作为图样`);
    }
    sourceIds.add(source.sourceId);
    const ref = sourceRef(source, draft.imageLocator);
    image = {
      uri: '',
      mimeType: source.mimeType,
      width: 0,
      height: 0,
      byteLength: 0,
      sha256: '',
      source: ref,
    };
    if (!signSources.length) signSources.push(ref);
  }
  return {
    id: draft.id,
    ...(draft.text.trim() ? { text: draft.text } : {}),
    ...(image ? { image } : {}),
    goods,
    sources: signSources,
    revision: 1,
    review: { status: 'pending', subjectRevision: 1 },
  };
}

export function buildTrademarkRequest(
  leftDraft: TrademarkSideDraft,
  rightDraft: TrademarkSideDraft,
  title: string,
  sources: readonly SourceDraft[],
  workspaceId?: string,
): IpReviewRunInput {
  if (!title.trim()) throw new Error('请填写核查标题');
  const sourceIds = new Set<string>();
  const left = buildTrademarkSide('left', leftDraft, sources, sourceIds);
  const right = buildTrademarkSide('right', rightDraft, sources, sourceIds);
  return {
    title: title.trim(),
    kind: 'trademark',
    ...(workspaceId ? { workspaceId } : {}),
    sources: usedMaterials(sources, sourceIds),
    input: { left, right },
  };
}

export function buildWorkRequest(
  draft: WorkDraft,
  title: string,
  sources: readonly SourceDraft[],
  workspaceId?: string,
): IpReviewRunInput {
  if (!title.trim()) throw new Error('请填写核查标题');
  if (!draft.workId.trim()) throw new Error('请填写作品标识');
  if (!draft.events.length) throw new Error('请至少添加一项作品事件');
  const sourceIds = new Set<string>();
  const events = draft.events.map((event) => {
    if (!event.kind) throw new Error(`请明确选择事件 ${event.id} 的类型，系统不会自动补全`);
    const eventSources: IpSourceRef[] = [];
    if (event.sourceId) {
      const source = requireSource(sources, event.sourceId, `事件 ${event.id}`);
      sourceIds.add(source.sourceId);
      eventSources.push(sourceRef(source, event.locator));
    }
    return {
      id: event.id,
      workId: draft.workId.trim(),
      kind: event.kind!,
      occurredAt: event.occurredAt,
      ...(event.capturedAt ? { capturedAt: event.capturedAt } : {}),
      ...(event.recordedAt ? { recordedAt: event.recordedAt } : {}),
      ...(event.assertionKey.trim() ? { assertionKey: event.assertionKey.trim() } : {}),
      ...(event.description.trim() ? { description: event.description } : {}),
      sources: eventSources,
      revision: 1,
      review: { status: 'pending' as const, subjectRevision: 1 },
    };
  });
  return {
    title: title.trim(),
    kind: 'work',
    ...(workspaceId ? { workspaceId } : {}),
    sources: usedMaterials(sources, sourceIds),
    input: { events, options: { workId: draft.workId.trim() } },
  };
}

export function isReviewResult(value: unknown): value is IpReviewResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<IpReviewResult>;
  return ['patent', 'trademark', 'work'].includes(candidate.kind ?? '')
    && typeof candidate.revision === 'number'
    && Boolean(candidate.result && typeof candidate.result === 'object')
    && Boolean(candidate.qa && typeof candidate.qa === 'object')
    && Array.isArray(candidate.sources);
}

export function isDeliveryResult(value: unknown): value is IpDeliveryResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<IpDeliveryResult>;
  return Boolean(candidate.record && candidate.manifest
    && candidate.record.docx?.path && candidate.record.pdf?.path
    && candidate.record.json?.path && candidate.record.archive?.path);
}

export function reviewKind(task: RuntimeTask): IpReviewKind | undefined {
  if (isReviewResult(task.result)) return task.result.kind;
  const request = (task.checkpoint as { request?: { kind?: unknown } } | undefined)?.request;
  return request?.kind === 'patent' || request?.kind === 'trademark' || request?.kind === 'work' ? request.kind : undefined;
}

export function dateRaw(entry: IpTimelineEntry): string {
  const date: IpEvidenceDate = entry.occurredAt.date;
  if (date.kind === 'unknown') return date.raw ? `${date.raw}（保持未知：${date.reason}）` : `未提供（${date.reason}）`;
  return date.raw;
}
