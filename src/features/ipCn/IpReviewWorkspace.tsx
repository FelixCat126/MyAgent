import React, { useEffect, useMemo, useState } from 'react';
import type { RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import type { EntitlementSnapshot } from '../entitlement/types';
import type {
  IpDeliveryResult,
  IpMaterialSourceInput,
  IpReviewKind,
  IpReviewResult,
  IpReviewRunInput,
} from './api';
import type {
  ClaimChartRow,
  ClaimNormalization,
  IpEvidenceDate,
  IpEvidenceEventKind,
  IpSourceQuality,
  IpSourceRef,
  IpTimelineEntry,
  ManualClaimLocation,
  PatentClaimChartInput,
  PatentClaimChartResult,
  PatentClaimKind,
  TrademarkComparisonResult,
  TrademarkSign,
} from './types';

const control = 'mt-1 w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 outline-none focus:border-cyan-600 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const button = 'inline-flex items-center justify-center rounded-md border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800';
const primaryButton = 'inline-flex items-center justify-center rounded-md bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-cyan-800 dark:hover:bg-cyan-700';
const panel = 'rounded-lg border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/40';

const WORKFLOWS: readonly { id: IpReviewKind; label: string }[] = [
  { id: 'patent', label: '专利权利要求' },
  { id: 'trademark', label: '商标材料' },
  { id: 'work', label: '作品时间线' },
];

const QUALITY_LABELS: Record<IpSourceQuality, string> = {
  original: '原件（用户确认）',
  'verified-copy': '已核验副本',
  'unverified-copy': '未核验副本',
  ocr: 'OCR 文本来源',
  manual: '人工整理来源',
  unknown: '质量未确认',
};

const EVENT_KIND_LABELS: Record<IpEvidenceEventKind, string> = {
  'creation-claim': '创作时间主张',
  fixation: '固定/存证',
  publication: '发表/公开',
  registration: '登记',
  license: '许可记录',
  capture: '捕获/取证',
  record: '其他记录',
};

const TASK_STATUS_LABELS: Record<RuntimeTask['status'], string> = {
  queued: '排队中',
  running: '运行中',
  awaiting_action: '待处理授权',
  completed: '已完成',
  failed: '失败',
  cancelled: '已取消',
  interrupted: '已中断',
};

interface SourceDraft {
  sourceId: string;
  path: string;
  name: string;
  mimeType: string;
  quality: IpSourceQuality;
  locator: string;
  ocr: boolean;
  truncated: boolean;
}

interface ClaimDraft {
  id: string;
  claimNumber: string;
  text: string;
  kind: PatentClaimKind;
  references: string;
  sourceId: string;
  locator: string;
  revision: number;
}

interface ComparisonDraft {
  id: string;
  text: string;
  sourceId: string;
  locator: string;
  revision: number;
}

interface ManualLocationDraft {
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

interface PatentDraft {
  patentId: string;
  selectedClaimId: string;
  selectionConfirmed: boolean;
  normalization: ClaimNormalization;
  claims: ClaimDraft[];
  materials: ComparisonDraft[];
  manualLocations: ManualLocationDraft[];
}

interface GoodsDraft {
  id: string;
  description: string;
  classNumber: string;
  classificationVersion: string;
  subclass: string;
  sourceId: string;
  locator: string;
}

interface TrademarkSideDraft {
  id: string;
  text: string;
  sourceId: string;
  locator: string;
  imageSourceId: string;
  imageLocator: string;
  goods: GoodsDraft[];
}

interface WorkEventDraft {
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

interface WorkDraft {
  workId: string;
  events: WorkEventDraft[];
}

const initialPatent = (): PatentDraft => ({
  patentId: '',
  selectedClaimId: '',
  selectionConfirmed: false,
  normalization: 'none',
  claims: [{ id: 'claim-1', claimNumber: '', text: '', kind: 'independent', references: '', sourceId: '', locator: '', revision: 1 }],
  materials: [{ id: 'material-1', text: '', sourceId: '', locator: '', revision: 1 }],
  manualLocations: [],
});

const initialGoods = (side: 'left' | 'right'): GoodsDraft => ({
  id: `${side}-goods-1`, description: '', classNumber: '', classificationVersion: '', subclass: '', sourceId: '', locator: '',
});

const initialTrademarkSide = (side: 'left' | 'right'): TrademarkSideDraft => ({
  id: `${side}-sign`, text: '', sourceId: '', locator: '', imageSourceId: '', imageLocator: '', goods: [initialGoods(side)],
});

const initialWork = (): WorkDraft => ({
  workId: '',
  events: [{
    id: 'event-1', kind: '', occurredAt: '', capturedAt: '', recordedAt: '', assertionKey: '', description: '', sourceId: '', locator: '',
  }],
});

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

function mimeForPath(path: string): string {
  const extension = fileName(path).split('.').pop()?.toLowerCase();
  if (extension === 'png') return 'image/png';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (extension === 'txt' || extension === 'md') return 'text/plain';
  return 'application/octet-stream';
}

function nextId(items: readonly { id: string }[], prefix: string): string {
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

function buildPatentRequest(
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

function patentDraftFromReview(review: IpReviewResult): { draft: PatentDraft; sources: SourceDraft[] } {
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
    // 主进程会解码真实文件并覆盖这些占位值；界面不猜测尺寸、字节数或哈希。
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

function buildTrademarkRequest(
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

function buildWorkRequest(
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

function isReviewResult(value: unknown): value is IpReviewResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<IpReviewResult>;
  return ['patent', 'trademark', 'work'].includes(candidate.kind ?? '')
    && typeof candidate.revision === 'number'
    && Boolean(candidate.result && typeof candidate.result === 'object')
    && Boolean(candidate.qa && typeof candidate.qa === 'object')
    && Array.isArray(candidate.sources);
}

function isDeliveryResult(value: unknown): value is IpDeliveryResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<IpDeliveryResult>;
  return Boolean(candidate.record && candidate.manifest
    && candidate.record.docx?.path && candidate.record.pdf?.path
    && candidate.record.json?.path && candidate.record.archive?.path);
}

function reviewKind(task: RuntimeTask): IpReviewKind | undefined {
  if (isReviewResult(task.result)) return task.result.kind;
  const request = (task.checkpoint as { request?: { kind?: unknown } } | undefined)?.request;
  return request?.kind === 'patent' || request?.kind === 'trademark' || request?.kind === 'work' ? request.kind : undefined;
}

function dateRaw(entry: IpTimelineEntry): string {
  const date: IpEvidenceDate = entry.occurredAt.date;
  if (date.kind === 'unknown') return date.raw ? `${date.raw}（保持未知：${date.reason}）` : `未提供（${date.reason}）`;
  return date.raw;
}

const SourceSelect: React.FC<{
  label: string;
  value: string;
  sources: readonly SourceDraft[];
  onChange: (value: string) => void;
  imageOnly?: boolean;
}> = ({ label, value, sources, onChange, imageOnly = false }) => (
  <label className="block text-xs font-medium">{label}
    <select aria-label={label} className={control} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{imageOnly ? '不绑定图样（不比较图样内容）' : '请选择已添加的来源文件'}</option>
      {sources.filter((source) => !imageOnly || source.mimeType === 'image/png' || source.mimeType === 'image/jpeg').map((source) => (
        <option key={source.sourceId} value={source.sourceId}>{source.sourceId} · {source.name}</option>
      ))}
    </select>
  </label>
);

const QaList: React.FC<{ review: IpReviewResult }> = ({ review }) => (
  <section className={`${panel} space-y-3`} aria-label="来源 QA 与人工复核">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold">来源 QA 与人工复核</h4>
      <span className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">待人工复核 {review.qa.pendingReviewCount} 项</span>
    </div>
    <p className="text-xs leading-5 text-stone-600 dark:text-slate-300">{review.qa.disclaimer} 定位仅表示按当前规则找到文本，未定位不等于未具备；所有事项均需人工判断。</p>
    <div className="grid gap-3 md:grid-cols-2">
      <div>
        <h5 className="text-xs font-semibold">核查事项（{review.qa.issues.length}）</h5>
        {review.qa.issues.length ? <ul className="mt-2 space-y-2">{review.qa.issues.map((issue) => (
          <li key={issue.id} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70" data-testid={`ip-qa-issue-${issue.code}`}>
            <span className="font-medium">{issue.severity === 'error' ? '需修正' : issue.severity === 'warning' ? '待复核' : '说明'} · {issue.code}</span>
            <p className="mt-1 leading-5">{issue.message}</p>
            {issue.sourceIds?.length ? <p className="mt-1 text-stone-500">来源：{issue.sourceIds.join('、')}</p> : null}
          </li>
        ))}</ul> : <p className="mt-2 text-xs text-stone-500">没有额外核查事项；不代表无需人工复核。</p>}
      </div>
      <div>
        <h5 className="text-xs font-semibold">来源警告（{review.qa.warnings.length}）</h5>
        {review.qa.warnings.length ? <ul className="mt-2 space-y-2">{review.qa.warnings.map((warning) => (
          <li key={warning.id} className="rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
            <span className="font-medium">{warning.code}{warning.sourceId ? ` · ${warning.sourceId}` : ''}</span>
            <p className="mt-1 leading-5">{warning.message}</p>
          </li>
        ))}</ul> : <p className="mt-2 text-xs text-stone-500">没有来源警告；仍应核对原件与完整性。</p>}
      </div>
    </div>
  </section>
);

const PatentResult: React.FC<{
  result: PatentClaimChartResult;
  onManualLocation?: (row: ClaimChartRow) => void;
}> = ({ result, onManualLocation }) => (
  <section className={panel} aria-label="专利候选分段与来源定位结果">
    <h4 className="text-sm font-semibold">专利候选分段与来源定位</h4>
    <p className="mt-1 text-xs text-stone-500">专利：{result.patentId} · 用户所选权利要求：{result.selectedClaimId ?? '未选择'} · 规范化：{result.normalization}</p>
    <p className="mt-2 text-xs leading-5 text-amber-800 dark:text-amber-200">{result.disclaimer}</p>
    {result.rows.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[720px] border-collapse text-left text-xs">
      <thead><tr className="border-b border-stone-200 dark:border-slate-700"><th className="p-2">候选要素</th><th className="p-2">对照材料</th><th className="p-2">定位状态</th><th className="p-2">材料原文与复核</th>{onManualLocation ? <th className="p-2">人工定位</th> : null}</tr></thead>
      <tbody>{result.rows.map((row) => <tr key={row.id} className="border-b border-stone-100 align-top dark:border-slate-800" data-testid={`ip-patent-row-${row.status}`}>
        <td className="max-w-xs whitespace-pre-wrap p-2">{row.element.text}</td>
        <td className="p-2">{row.materialId}</td>
        <td className="p-2">{row.status === 'located' ? `已定位（${row.basis === 'verbatim' ? '逐字' : row.basis === 'normalized-verbatim' ? '明确规范化后逐字' : '人工确认'}）` : '未在此材料定位'}</td>
        <td className="max-w-sm whitespace-pre-wrap p-2">{row.materialExcerpt ?? row.note ?? '未定位不等于未具备该特征。'}<br /><span className="text-stone-500">复核状态：{row.review.status === 'pending' ? '待人工复核' : row.review.status}</span></td>
        {onManualLocation ? <td className="p-2"><button type="button" className={button} aria-label={`人工定位 ${row.element.id} ${row.materialId}`} onClick={() => onManualLocation(row)}>人工定位</button></td> : null}
      </tr>)}</tbody>
    </table></div> : <p className="mt-3 text-xs text-stone-500">未生成对照行，请查看 QA 事项。</p>}
  </section>
);

const TrademarkResult: React.FC<{ result: TrademarkComparisonResult }> = ({ result }) => (
  <section className={`${panel} space-y-3`} aria-label="商标文字商品与图样元数据结果">
    <div><h4 className="text-sm font-semibold">商标文字、商品与图样元数据</h4><p className="mt-1 text-xs leading-5 text-stone-500">{result.disclaimer}</p></div>
    <div className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70">
      规范化文字比较：<strong>{result.text.status === 'same' ? '相同' : result.text.status === 'different' ? '不同' : '未知（至少一侧未提供文字）'}</strong>
      <span className="ml-2 text-stone-500">仅为明确规范化步骤的文字结果，不是混淆判断。</span>
    </div>
    <div className="grid gap-2 md:grid-cols-2">{([['left', result.left], ['right', result.right]] as const).map(([side, sign]) => (
      <div key={side} className="rounded border border-stone-200 p-2 text-xs dark:border-slate-700">
        <h5 className="font-medium">{side === 'left' ? '左侧' : '右侧'}图样元数据</h5>
        {sign.image ? <p className="mt-1 break-all">{sign.image.mimeType} · {sign.image.width} × {sign.image.height} · {sign.image.byteLength} 字节<br />sourceId：{sign.image.source.id}<br />SHA-256：{sign.image.sha256}</p> : <p className="mt-1 text-stone-500">未提供真实 PNG/JPEG 图样，不比较图样内容。</p>}
      </div>
    ))}</div>
    <div><h5 className="text-xs font-semibold">商品/服务对照行（{result.goodsRows.length}）</h5>
      {result.goodsRows.length ? <ul className="mt-2 space-y-2">{result.goodsRows.map((row) => <li key={row.id} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70">
        <span className="font-medium">第 {row.classNumber} 类 · {row.classificationVersion} · {row.kind === 'exact-description' ? '规范化描述相同' : '同类别同版本交集'}</span>
        <p className="mt-1">左：{row.leftDescription}<br />右：{row.rightDescription}</p>
      </li>)}</ul> : <p className="mt-2 text-xs text-stone-500">没有符合明确比较条件的商品/服务对照行。</p>}
    </div>
  </section>
);

const WorkResult: React.FC<{ result: import('./types').IpEvidenceTimeline }> = ({ result }) => (
  <section className={panel} aria-label="作品来源事件时间线结果">
    <h4 className="text-sm font-semibold">作品来源事件时间线</h4>
    <p className="mt-1 text-xs leading-5 text-stone-500">{result.disclaimer} 时间精度和时区缺口原样保留，不自动补齐。</p>
    <ol className="mt-3 space-y-2 border-l border-stone-300 pl-3 dark:border-slate-600">{result.entries.map((entry) => (
      <li key={entry.event.id} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70" data-testid="ip-work-event">
        <div className="flex flex-wrap gap-2"><strong>{EVENT_KIND_LABELS[entry.event.kind]}</strong><span>{entry.event.id}</span><span>{entry.occurredAt.orderable ? `可按 ${entry.occurredAt.precision} 精度排序` : '不可排序/日期未知'}</span></div>
        <p className="mt-1">发生时间原文：{dateRaw(entry)}</p>
        {entry.event.description ? <p className="mt-1 whitespace-pre-wrap">{entry.event.description}</p> : null}
        <p className="mt-1 text-stone-500">来源：{entry.event.sources.map((source) => source.id).join('、') || '未绑定（不参与最早有来源主张）'} · 复核：{entry.event.review?.status === 'pending' ? '待人工复核' : entry.event.review?.status ?? '未确认'}</p>
      </li>
    ))}</ol>
    <p className="mt-3 text-xs">最早有来源日期主张：{result.earliest.status === 'answered' ? `${result.earliest.assertion?.eventId ?? ''}（仅按已声明日期精度）` : result.earliest.status === 'ambiguous' ? '存在多个并列候选，未自动任选' : '没有可排序的有来源日期主张'}。</p>
    {result.conflicts.length ? <div className="mt-3 rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-100"><strong>日期冲突并列保留（{result.conflicts.length}）</strong>{result.conflicts.map((conflict) => <p key={conflict.id} className="mt-1">{conflict.eventIds.join('、')}：{conflict.dates.map((date) => `${date.eventId}=${date.raw}`).join('；')}</p>)}</div> : null}
  </section>
);

const ReviewResultView: React.FC<{
  review: IpReviewResult;
  onOpen: (path: string, label: string) => void;
  onManualLocation?: (row: ClaimChartRow) => void;
  manualLocationSlot?: React.ReactNode;
}> = ({ review, onOpen, onManualLocation, manualLocationSlot }) => (
  <div className="space-y-3" data-testid="ip-review-result">
    <div className="rounded-lg border border-cyan-200 bg-cyan-50/60 p-3 text-xs leading-5 text-cyan-950 dark:border-cyan-900 dark:bg-cyan-950/20 dark:text-cyan-100">
      确定性来源核查结果，仅供人工复核；不自动生成侵权、无效、近似、混淆或权属结论。未定位不等于未具备，定位也不等于法律评价。
    </div>
    {review.result.kind === 'patent' ? <PatentResult result={review.result as PatentClaimChartResult} onManualLocation={onManualLocation} /> : null}
    {manualLocationSlot}
    {review.result.kind === 'trademark' ? <TrademarkResult result={review.result as TrademarkComparisonResult} /> : null}
    {review.result.kind === 'work' ? <WorkResult result={review.result} /> : null}
    <QaList review={review} />
    <section className={panel} aria-label="冻结来源材料">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">冻结来源材料（{review.sources.length}）</h4><button type="button" className={button} onClick={() => onOpen(review.reviewJson.path, '核查 JSON')}>打开核查 JSON</button></div>
      <ul className="mt-2 space-y-2">{review.sources.map((source) => <li key={source.sourceId} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70" data-testid={`ip-frozen-source-${source.sourceId}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><span><strong>{source.sourceId}</strong> · {source.name}</span><button type="button" className={button} onClick={() => onOpen(source.path, `固化原件 ${source.sourceId}`)}>打开固化原件</button></div>
        <p className="mt-1 break-all text-stone-500">{source.path}<br />{source.mimeType} · {source.size} 字节 · SHA-256 {source.sha256}{source.ocr ? ' · OCR 待复核' : ''}{source.truncated ? ' · 截断待复核' : ''}</p>
      </li>)}</ul>
    </section>
  </div>
);

export interface IpReviewWorkspaceProps {
  workspaceId?: string;
  active: boolean;
}

export const IpReviewWorkspace: React.FC<IpReviewWorkspaceProps> = ({ workspaceId, active }) => {
  const [kind, setKind] = useState<IpReviewKind>('patent');
  const [title, setTitle] = useState('知识产权来源核查');
  const [sources, setSources] = useState<SourceDraft[]>([]);
  const [manualSourcePath, setManualSourcePath] = useState('');
  const [patent, setPatent] = useState<PatentDraft>(initialPatent);
  const [leftTrademark, setLeftTrademark] = useState<TrademarkSideDraft>(() => initialTrademarkSide('left'));
  const [rightTrademark, setRightTrademark] = useState<TrademarkSideDraft>(() => initialTrademarkSide('right'));
  const [work, setWork] = useState<WorkDraft>(initialWork);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>({ tasks: [], schedules: [], connections: [] });
  const [entitlement, setEntitlement] = useState<EntitlementSnapshot>();
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [manualEditor, setManualEditor] = useState<ManualLocationDraft | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let mounted = true;
    void window.electron.runtimeGetState().then((value) => { if (mounted) setSnapshot(value); }).catch((reason) => {
      if (mounted) setError(reason instanceof Error ? reason.message : String(reason));
    });
    const unsubscribe = window.electron.onRuntimeChanged((value) => { if (mounted) setSnapshot(value); });
    void window.electron.entitlementGet('ip-cn').then((value) => { if (mounted) setEntitlement(value); }).catch((reason) => {
      if (mounted) setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { mounted = false; unsubscribe(); };
  }, []);

  const reviews = useMemo(() => snapshot.tasks.filter((task) => task.kind === 'ip-review'
    && (!workspaceId || task.workspaceId === workspaceId)
    && reviewKind(task) === kind).sort((left, right) => right.createdAt - left.createdAt), [snapshot.tasks, workspaceId, kind]);
  const selectedTask = reviews.find((task) => task.id === selectedTaskId) ?? reviews[0];
  const selectedReview = selectedTask?.status === 'completed' && isReviewResult(selectedTask.result) ? selectedTask.result : undefined;
  useEffect(() => {
    setManualEditor(null);
  }, [selectedTask?.id, kind]);
  const deliveries = useMemo(() => snapshot.tasks.filter((task) => task.kind === 'ip-delivery'
    && (!workspaceId || task.workspaceId === workspaceId)
    && selectedTask && (task.parentTaskId === selectedTask.id
      || (isDeliveryResult(task.result) && task.result.record.reviewTaskId === selectedTask.id)))
    .sort((left, right) => right.createdAt - left.createdAt), [snapshot.tasks, workspaceId, selectedTask]);
  const entitled = entitlement?.active === true;
  const canCreate = active && entitled && !busy;

  const registerSourcePaths = (paths: readonly string[]): number => {
    const additions: SourceDraft[] = [];
    const knownPaths = new Set(sources.map((source) => source.path));
    const knownIds = new Set(sources.map((source) => source.sourceId));
    let sequence = sources.length + 1;
    for (const path of paths) {
      if (!path || knownPaths.has(path)) continue;
      while (knownIds.has(`source-${sequence}`)) sequence += 1;
      const sourceId = `source-${sequence}`;
      sequence += 1;
      knownIds.add(sourceId);
      knownPaths.add(path);
      additions.push({
        sourceId,
        path,
        name: fileName(path),
        mimeType: mimeForPath(path),
        quality: 'unknown',
        locator: '',
        ocr: false,
        truncated: false,
      });
    }
    if (additions.length) {
      setSources((current) => [...current, ...additions]);
      setNotice(`已登记 ${additions.length} 个真实文件；请继续绑定 sourceId 并手工填写结构化文本。`);
    }
    return additions.length;
  };

  const addSources = async (): Promise<void> => {
    setError('');
    try {
      const paths = await window.electron.redlineChoose();
      registerSourcePaths(paths);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const addManualSource = (): void => {
    setError('');
    const path = manualSourcePath.trim();
    if (!path) {
      setError('请输入真实来源文件的绝对路径');
      return;
    }
    if (registerSourcePaths([path])) setManualSourcePath('');
  };

  const updateSource = (sourceId: string, patch: Partial<SourceDraft>): void => {
    setSources((current) => current.map((source) => source.sourceId === sourceId ? { ...source, ...patch } : source));
  };

  const updateClaim = (claimId: string, patch: Partial<ClaimDraft>): void => {
    setPatent((current) => ({
      ...current,
      claims: current.claims.map((claim) => claim.id === claimId ? { ...claim, ...patch } : claim),
      manualLocations: current.manualLocations.filter((location) => location.claimId !== claimId),
      ...(current.selectedClaimId === claimId ? { selectionConfirmed: false } : {}),
      ...(patch.kind !== undefined && patch.kind !== 'independent' && current.selectedClaimId === claimId ? { selectedClaimId: '' } : {}),
    }));
  };

  const updateSide = (side: 'left' | 'right', patch: Partial<TrademarkSideDraft>): void => {
    const setter = side === 'left' ? setLeftTrademark : setRightTrademark;
    setter((current) => ({ ...current, ...patch }));
  };

  const updateGoods = (side: 'left' | 'right', goodsId: string, patch: Partial<GoodsDraft>): void => {
    const setter = side === 'left' ? setLeftTrademark : setRightTrademark;
    setter((current) => ({ ...current, goods: current.goods.map((item) => item.id === goodsId ? { ...item, ...patch } : item) }));
  };

  const currentRequest = (): IpReviewRunInput => {
    if (kind === 'patent') return buildPatentRequest(patent, title, sources, workspaceId);
    if (kind === 'trademark') return buildTrademarkRequest(leftTrademark, rightTrademark, title, sources, workspaceId);
    return buildWorkRequest(work, title, sources, workspaceId);
  };

  const ensureCanCreate = (): void => {
    if (!active) throw new Error('当前工作区未激活，不能创建新任务；历史结果和文件仍可查看、打开');
    if (!entitled) throw new Error(entitlement?.message || '知识产权核查包欠费或未激活，不能创建新任务；历史结果仍可查看');
  };

  const runReview = async (): Promise<void> => {
    setError(''); setNotice('');
    try {
      ensureCanCreate();
      const request = currentRequest();
      setBusy('review');
      const response = await window.electron.ipReviewRun(request);
      if (!response.ok) throw new Error(response.error);
      setSelectedTaskId(response.taskId);
      setNotice(`已创建持久核查任务 ${response.taskId}，结果将通过 runtime 状态更新。`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy('');
    }
  };

  const reviseReview = async (): Promise<void> => {
    setError(''); setNotice('');
    if (!selectedTask || !selectedReview) return;
    try {
      ensureCanCreate();
      const input = currentRequest();
      setBusy('revise');
      const response = await window.electron.ipReviewRevise({
        taskId: selectedTask.id,
        input,
        expectedRevision: selectedReview.revision,
      });
      if (!response.ok) throw new Error(response.error);
      setSelectedTaskId(response.taskId);
      setNotice(`已基于 v${selectedReview.revision} 的当前表单创建修订任务 ${response.taskId}。`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy('');
    }
  };

  const deliverReview = async (): Promise<void> => {
    setError(''); setNotice('');
    if (!selectedTask || !selectedReview) return;
    try {
      ensureCanCreate();
      setBusy('delivery');
      const response = await window.electron.ipDeliveryRun({ taskId: selectedTask.id });
      if (!response.ok) throw new Error(response.error);
      setNotice(`已创建 v${selectedReview.revision} 的交付任务 ${response.taskId}。`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy('');
    }
  };

  const openFile = async (path: string, label: string): Promise<void> => {
    setError('');
    try {
      const response = await window.electron.openLocalFile({ path });
      if (!response.ok) throw new Error(response.error || `无法打开${label}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const beginManualLocation = (row: ClaimChartRow): void => {
    if (!selectedReview || selectedReview.result.kind !== 'patent') return;
    const input = selectedReview.input as PatentClaimChartInput;
    const claim = input.claims.find((item) => item.id === row.element.claimId);
    if (!claim) {
      setError('找不到该候选要素对应的权利要求，不能创建人工定位');
      return;
    }
    setError(''); setNotice('');
    setManualEditor({
      elementId: row.element.id,
      claimId: claim.id,
      materialId: '',
      claimRevision: claim.revision,
      materialRevision: 0,
      excerpt: '',
      locator: '',
      reason: '',
      confirmed: false,
    });
  };

  const submitManualLocation = async (): Promise<void> => {
    if (!selectedTask || !selectedReview || selectedReview.result.kind !== 'patent' || !manualEditor) return;
    setError(''); setNotice('');
    try {
      ensureCanCreate();
      if (!manualEditor.materialId) throw new Error('请明确选择人工定位的对照材料 materialId');
      if (!manualEditor.locator.trim() || !manualEditor.reason.trim()) throw new Error('请填写人工定位 locator 和确认理由');
      if (!manualEditor.confirmed) throw new Error('请明确确认人工定位与当前 claim/material revision');
      const base = patentDraftFromReview(selectedReview);
      const draft: PatentDraft = {
        ...base.draft,
        manualLocations: [
          ...base.draft.manualLocations.filter((location) => !(location.elementId === manualEditor.elementId
            && location.materialId === manualEditor.materialId)),
          manualEditor,
        ],
      };
      const checkpointTitle = (selectedTask.checkpoint as { request?: { title?: unknown } } | undefined)?.request?.title;
      const revisionTitle = typeof checkpointTitle === 'string' && checkpointTitle.trim() ? checkpointTitle : title;
      // 显式人工定位从所选持久版本构造表单，保留原 claim/material revision 和真实来源。
      const input = buildPatentRequest(draft, revisionTitle, base.sources, workspaceId ?? selectedTask.workspaceId);
      setPatent(draft);
      setSources(base.sources);
      setTitle(revisionTitle);
      setBusy('manual-revise');
      const response = await window.electron.ipReviewRevise({
        taskId: selectedTask.id,
        input,
        expectedRevision: selectedReview.revision,
      });
      if (!response.ok) throw new Error(response.error);
      setSelectedTaskId(response.taskId);
      setManualEditor(null);
      setNotice(`已创建人工定位修订任务 ${response.taskId}；仅记录来源定位与人工确认，不生成侵权或具备结论。`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy('');
    }
  };

  const renderTrademarkSide = (side: 'left' | 'right', draft: TrademarkSideDraft): React.ReactNode => {
    const sideLabel = side === 'left' ? '左侧商标' : '右侧商标';
    return <section className={`${panel} space-y-3`} aria-label={`${sideLabel}结构化材料`}>
      <h4 className="text-sm font-semibold">{sideLabel}</h4>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-xs font-medium">{sideLabel}文字（图形商标可留空）<input aria-label={`${sideLabel}文字`} className={control} value={draft.text} onChange={(event) => updateSide(side, { text: event.target.value })} /></label>
        <SourceSelect label={`${sideLabel}文字来源`} value={draft.sourceId} sources={sources} onChange={(sourceId) => updateSide(side, { sourceId })} />
        <label className="text-xs font-medium">{sideLabel}文字定位说明<input aria-label={`${sideLabel}文字定位说明`} className={control} value={draft.locator} placeholder="如：注册证第 1 页" onChange={(event) => updateSide(side, { locator: event.target.value })} /></label>
        <SourceSelect label={`${sideLabel}真实 PNG/JPEG 图样`} imageOnly value={draft.imageSourceId} sources={sources} onChange={(imageSourceId) => updateSide(side, { imageSourceId })} />
        <label className="text-xs font-medium md:col-span-2">{sideLabel}图样定位说明<input aria-label={`${sideLabel}图样定位说明`} className={control} value={draft.imageLocator} onChange={(event) => updateSide(side, { imageLocator: event.target.value })} /></label>
      </div>
      <p className="text-[11px] leading-5 text-stone-500">图样尺寸、字节数与 SHA-256 由主进程从真实 PNG/JPEG 解码计算；本工作区不读取图片内容，也不进行图样近似或混淆判断。</p>
      <div className="space-y-3"><div className="flex items-center justify-between"><h5 className="text-xs font-semibold">商品/服务与分类</h5><button type="button" className={button} onClick={() => updateSide(side, { goods: [...draft.goods, { ...initialGoods(side), id: nextId(draft.goods, `${side}-goods`) }] })}>添加商品/服务</button></div>
        {draft.goods.map((item, index) => <div key={item.id} className="rounded border border-stone-200 p-2 dark:border-slate-700">
          <div className="mb-2 flex items-center justify-between"><span className="text-xs font-medium">项目 {index + 1} · {item.id}</span>{draft.goods.length > 1 ? <button type="button" className={button} aria-label={`删除${sideLabel}商品 ${index + 1}`} onClick={() => updateSide(side, { goods: draft.goods.filter((goods) => goods.id !== item.id) })}>删除</button> : null}</div>
          <div className="grid gap-2 md:grid-cols-2">
            <label className="text-xs md:col-span-2">商品/服务原文<textarea aria-label={`${sideLabel}商品描述 ${index + 1}`} className={`${control} min-h-16`} value={item.description} onChange={(event) => updateGoods(side, item.id, { description: event.target.value })} /></label>
            <label className="text-xs">类别（1–45）<input aria-label={`${sideLabel}类别 ${index + 1}`} type="number" min={1} max={45} className={control} value={item.classNumber} onChange={(event) => updateGoods(side, item.id, { classNumber: event.target.value })} /></label>
            <label className="text-xs">分类版本（手工填写）<input aria-label={`${sideLabel}分类版本 ${index + 1}`} className={control} value={item.classificationVersion} placeholder="如：NCL-12-2026" onChange={(event) => updateGoods(side, item.id, { classificationVersion: event.target.value })} /></label>
            <label className="text-xs">类似群（可选）<input aria-label={`${sideLabel}类似群 ${index + 1}`} className={control} value={item.subclass} onChange={(event) => updateGoods(side, item.id, { subclass: event.target.value })} /></label>
            <label className="text-xs">商品来源定位<input aria-label={`${sideLabel}商品定位 ${index + 1}`} className={control} value={item.locator} onChange={(event) => updateGoods(side, item.id, { locator: event.target.value })} /></label>
            <div className="md:col-span-2"><SourceSelect label={`${sideLabel}商品来源 ${index + 1}`} value={item.sourceId} sources={sources} onChange={(sourceId) => updateGoods(side, item.id, { sourceId })} /></div>
          </div>
        </div>)}
      </div>
    </section>;
  };

  const selectedPatentInput = selectedReview?.result.kind === 'patent' ? selectedReview.input as PatentClaimChartInput : undefined;
  const selectedPatentResult = selectedReview?.result.kind === 'patent' ? selectedReview.result : undefined;
  const manualMaterial = selectedPatentInput?.materials.find((material) => material.id === manualEditor?.materialId);
  const manualClaim = selectedPatentInput?.claims.find((claim) => claim.id === manualEditor?.claimId);
  const manualElement = selectedPatentResult?.rows.find((row) => row.element.id === manualEditor?.elementId)?.element;
  const manualExcerptMismatch = Boolean(manualMaterial && manualEditor?.excerpt
    && !manualMaterial.text.includes(manualEditor.excerpt));
  const manualLocationPanel = manualEditor && selectedPatentInput && selectedReview ? <section className={`${panel} space-y-3 border-cyan-300`} aria-label="人工定位修订">
    <div><h4 className="text-sm font-semibold">人工定位并形成新 revision</h4><p className="mt-1 text-xs leading-5 text-stone-500">候选：{manualEditor.elementId} · {manualElement?.text ?? '候选原文'}。这里只记录人工来源定位，不表示该特征已具备，也不形成侵权结论。</p></div>
    <div className="grid gap-3 md:grid-cols-2">
      <label className="text-xs font-medium">对照材料 materialId（明确选择）<select aria-label="人工定位对照材料" className={control} value={manualEditor.materialId} onChange={(event) => {
        const material = selectedPatentInput.materials.find((item) => item.id === event.target.value);
        setManualEditor((current) => current ? { ...current, materialId: event.target.value, materialRevision: material?.revision ?? 0, excerpt: '', confirmed: false } : current);
      }}><option value="">请选择对照材料</option>{selectedPatentInput.materials.map((material) => <option key={material.id} value={material.id}>{material.id} · {material.source.id} · v{material.revision}</option>)}</select></label>
      <div className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70">真实来源 sourceId：<strong>{manualMaterial?.source.id ?? '选择材料后显示'}</strong><br />claim revision：{manualEditor.claimRevision} · material revision：{manualEditor.materialRevision || '待选择'}</div>
      <label className="text-xs font-medium md:col-span-2">与材料原文完全一致的摘录<textarea aria-label="人工定位摘录" className={`${control} min-h-20`} value={manualEditor.excerpt} onChange={(event) => setManualEditor((current) => current ? { ...current, excerpt: event.target.value, confirmed: false } : current)} /></label>
    </div>
    {manualMaterial ? <details className="text-xs"><summary className="cursor-pointer">查看所选材料结构化原文（人工核对，不自动填入）</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2 dark:bg-slate-900/70">{manualMaterial.text}</pre></details> : null}
    {manualExcerptMismatch ? <p className="text-xs text-rose-600">当前摘录不是所选材料原文的精确子串，请人工修正。</p> : null}
    <div className="grid gap-3 md:grid-cols-2"><label className="text-xs font-medium">来源 locator<input aria-label="人工定位 locator" className={control} value={manualEditor.locator} placeholder="如：第 2 页第 3 段" onChange={(event) => setManualEditor((current) => current ? { ...current, locator: event.target.value, confirmed: false } : current)} /></label>
      <label className="text-xs font-medium">人工确认理由<input aria-label="人工定位理由" className={control} value={manualEditor.reason} placeholder="说明人工核对依据，不填写法律结论" onChange={(event) => setManualEditor((current) => current ? { ...current, reason: event.target.value, confirmed: false } : current)} /></label></div>
    <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={manualEditor.confirmed} onChange={(event) => setManualEditor((current) => current ? { ...current, confirmed: event.target.checked } : current)} />我确认该摘录与材料原文一致，locator 可人工复核，且确认对应当前 claim v{manualClaim?.revision ?? manualEditor.claimRevision} / material v{manualEditor.materialRevision || '待选择'}。</label>
    <div className="flex flex-wrap gap-2"><button type="button" className={primaryButton} disabled={!canCreate || manualExcerptMismatch} onClick={() => void submitManualLocation()}>{busy === 'manual-revise' ? '正在创建人工定位修订…' : `确认人工定位并创建 v${selectedReview.revision + 1} 修订`}</button><button type="button" className={button} onClick={() => setManualEditor(null)}>取消人工定位</button></div>
  </section> : null;

  return (
    <div className="space-y-4 text-stone-800 dark:text-slate-100" data-testid="ip-review-workspace">
      <header>
        <h2 className="text-base font-semibold">知识产权来源核查工作区</h2>
        <p className="mt-1 text-xs leading-5 text-stone-500 dark:text-slate-400">结构化文本与真实原件分开提交。DOCX/PDF 仅作为固化原件保存，不会在本工作区自动解析为权利要求、对照文本、商品或事件。</p>
      </header>

      {!active ? <p role="status" className="rounded-lg border border-stone-300 bg-stone-50 p-2 text-xs text-stone-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">当前工作区未激活：禁止新建核查、修订和交付任务；历史任务、结果与文件仍可查看和打开。</p> : null}
      {entitlement && !entitled ? <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">欠费或未激活：{entitlement.message}。仅禁止新任务，历史成果不受影响。</p> : null}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="知识产权工作流">
        {WORKFLOWS.map((workflow) => <button key={workflow.id} type="button" role="tab" aria-selected={kind === workflow.id} className={`${button} ${kind === workflow.id ? 'border-cyan-700 bg-cyan-50 text-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-100' : ''}`} onClick={() => { setKind(workflow.id); setError(''); setNotice(''); }}>{workflow.label}</button>)}
      </div>

      <section className={`${panel} space-y-3`} aria-label="真实来源文件登记">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">真实来源文件</h3><p className="mt-1 text-[11px] text-stone-500">选择只登记路径与 sourceId；请继续在各字段中明确绑定，并人工录入结构化内容。</p></div><button type="button" className={button} onClick={() => void addSources()}>选择真实来源材料</button></div>
        {sources.length ? <ul className="space-y-2">{sources.map((source) => <li key={source.sourceId} className="rounded border border-stone-200 p-2 dark:border-slate-700" data-testid={`ip-source-${source.sourceId}`}>
          <div className="flex flex-wrap items-center gap-2 text-xs"><strong>{source.sourceId}</strong><span>{source.name}</span><span className="text-stone-500">{source.mimeType}</span></div>
          <p className="mt-1 break-all text-[11px] text-stone-500" title={source.path}>{source.path}</p>
          <div className="mt-2 grid gap-2 md:grid-cols-3">
            <label className="text-xs">来源质量<select aria-label={`${source.sourceId} 来源质量`} className={control} value={source.quality} onChange={(event) => updateSource(source.sourceId, { quality: event.target.value as IpSourceQuality })}>{Object.entries(QUALITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            <label className="text-xs md:col-span-2">统一定位说明（可被字段定位覆盖）<input aria-label={`${source.sourceId} 统一定位说明`} className={control} value={source.locator} onChange={(event) => updateSource(source.sourceId, { locator: event.target.value })} /></label>
          </div>
          <div className="mt-2 flex flex-wrap gap-4 text-xs"><label><input type="checkbox" className="mr-1" checked={source.ocr} onChange={(event) => updateSource(source.sourceId, { ocr: event.target.checked })} />包含 OCR，需人工对照</label><label><input type="checkbox" className="mr-1" checked={source.truncated} onChange={(event) => updateSource(source.sourceId, { truncated: event.target.checked })} />材料可能截断/不完整</label></div>
        </li>)}</ul> : <p className="rounded border border-dashed border-stone-300 p-3 text-xs text-stone-500 dark:border-slate-700">尚未添加文件。不会把 DOCX/PDF 文件选择当作自动文本解析。</p>}
        <details className="rounded border border-stone-200 p-2 text-xs dark:border-slate-700">
          <summary className="cursor-pointer font-medium">PNG/JPEG 未显示在文档选择器时，登记绝对路径</summary>
          <p className="mt-2 leading-5 text-stone-500">现有 redlineChoose 使用文档筛选器。此处只补充登记真实图样路径；仍由主进程读取并校验 PNG/JPEG 字节、计算元数据，不在前端解析。</p>
          <div className="mt-2 flex flex-wrap items-end gap-2"><label className="min-w-56 flex-1">真实来源文件绝对路径<input aria-label="真实来源文件绝对路径" className={control} value={manualSourcePath} placeholder="/完整路径/图样.png" onChange={(event) => setManualSourcePath(event.target.value)} /></label><button type="button" className={button} onClick={addManualSource}>登记真实文件路径</button></div>
        </details>
      </section>

      <label className="block text-xs font-medium">核查标题<input aria-label="核查标题" className={control} value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} /></label>

      {kind === 'patent' ? <div className="space-y-3" data-testid="ip-patent-form">
        <section className={`${panel} space-y-3`}>
          <div className="grid gap-3 md:grid-cols-2"><label className="text-xs font-medium">专利标识/申请号<input aria-label="专利标识" className={control} value={patent.patentId} onChange={(event) => setPatent((current) => ({ ...current, patentId: event.target.value, selectionConfirmed: false }))} /></label>
            <label className="text-xs font-medium">本次对照的独立权利要求（必须明确选择）<select aria-label="选择独立权利要求" className={control} value={patent.selectedClaimId} onChange={(event) => setPatent((current) => ({ ...current, selectedClaimId: event.target.value, selectionConfirmed: false, manualLocations: [] }))}><option value="">不自动选择，请人工选择</option>{patent.claims.filter((claim) => claim.kind === 'independent').map((claim) => <option key={claim.id} value={claim.id}>{claim.claimNumber || claim.id} · {claim.id}</option>)}</select></label>
          </div>
          <label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={patent.selectionConfirmed} onChange={(event) => setPatent((current) => ({ ...current, selectionConfirmed: event.target.checked }))} />我确认所选独立权利要求的全文、类型和当前表单版本；任何所选文本修改后需重新确认。</label>
          <label className="block text-xs font-medium">定位规则<select aria-label="专利定位规则" className={control} value={patent.normalization} onChange={(event) => setPatent((current) => ({ ...current, normalization: event.target.value as ClaimNormalization }))}><option value="none">仅逐字定位（默认）</option><option value="nfkc-whitespace">明确启用 NFKC 与空白规范化后逐字定位</option></select></label>
        </section>
        {patent.claims.map((claim, index) => <section key={claim.id} className={`${panel} space-y-3`} aria-label={`权利要求 ${index + 1}`}>
          <div className="flex items-center justify-between"><h4 className="text-sm font-semibold">权利要求 {index + 1} · {claim.id}</h4><div className="flex gap-2"><button type="button" className={button} onClick={() => setPatent((current) => ({ ...current, claims: [...current.claims, { id: nextId(current.claims, 'claim'), claimNumber: '', text: '', kind: 'independent', references: '', sourceId: '', locator: '', revision: 1 }] }))}>添加权利要求</button>{patent.claims.length > 1 ? <button type="button" className={button} aria-label={`删除权利要求 ${index + 1}`} onClick={() => setPatent((current) => ({ ...current, claims: current.claims.filter((item) => item.id !== claim.id), manualLocations: current.manualLocations.filter((location) => location.claimId !== claim.id), ...(current.selectedClaimId === claim.id ? { selectedClaimId: '', selectionConfirmed: false } : {}) }))}>删除</button> : null}</div></div>
          <div className="grid gap-3 md:grid-cols-2"><label className="text-xs">权利要求编号<input aria-label={`权利要求编号 ${index + 1}`} className={control} value={claim.claimNumber} onChange={(event) => updateClaim(claim.id, { claimNumber: event.target.value })} /></label>
            <label className="text-xs">权利要求类型<select aria-label={`权利要求类型 ${index + 1}`} className={control} value={claim.kind} onChange={(event) => updateClaim(claim.id, { kind: event.target.value as PatentClaimKind })}><option value="independent">独立权利要求</option><option value="dependent">从属权利要求</option><option value="unknown">类型未确认</option></select></label>
            <label className="text-xs md:col-span-2">权利要求完整原文（不自动从 DOCX/PDF 提取）<textarea aria-label={`权利要求全文 ${index + 1}`} className={`${control} min-h-28`} value={claim.text} onChange={(event) => updateClaim(claim.id, { text: event.target.value })} /></label>
            <label className="text-xs">引用权利要求编号（可选，逗号分隔）<input aria-label={`引用权利要求编号 ${index + 1}`} className={control} value={claim.references} onChange={(event) => updateClaim(claim.id, { references: event.target.value })} /></label>
            <label className="text-xs">权利要求来源定位<input aria-label={`权利要求定位 ${index + 1}`} className={control} value={claim.locator} placeholder="如：权利要求书第 1 页第 1 项" onChange={(event) => updateClaim(claim.id, { locator: event.target.value })} /></label>
            <div className="md:col-span-2"><SourceSelect label={`权利要求来源 ${index + 1}`} value={claim.sourceId} sources={sources} onChange={(sourceId) => updateClaim(claim.id, { sourceId })} /></div>
          </div>
        </section>)}
        <section className={`${panel} space-y-3`} aria-label="结构化对照材料">
          <div className="flex items-center justify-between"><div><h4 className="text-sm font-semibold">结构化对照材料</h4><p className="mt-1 text-[11px] text-stone-500">必须手工填写用于逐字定位的文本；固化 PDF/DOCX 原件不会替代此字段。</p></div><button type="button" className={button} onClick={() => setPatent((current) => ({ ...current, materials: [...current.materials, { id: nextId(current.materials, 'material'), text: '', sourceId: '', locator: '', revision: 1 }] }))}>添加对照材料</button></div>
          {patent.materials.map((material, index) => <div key={material.id} className="rounded border border-stone-200 p-2 dark:border-slate-700">
            <div className="mb-2 flex items-center justify-between"><span className="text-xs font-medium">材料 {index + 1} · {material.id}</span>{patent.materials.length > 1 ? <button type="button" className={button} aria-label={`删除对照材料 ${index + 1}`} onClick={() => setPatent((current) => ({ ...current, materials: current.materials.filter((item) => item.id !== material.id), manualLocations: current.manualLocations.filter((location) => location.materialId !== material.id) }))}>删除</button> : null}</div>
            <label className="block text-xs">对照材料结构化文本<textarea aria-label={`对照材料文本 ${index + 1}`} className={`${control} min-h-24`} value={material.text} onChange={(event) => setPatent((current) => ({ ...current, materials: current.materials.map((item) => item.id === material.id ? { ...item, text: event.target.value } : item), manualLocations: current.manualLocations.filter((location) => location.materialId !== material.id) }))} /></label>
            <div className="mt-2 grid gap-2 md:grid-cols-2"><SourceSelect label={`对照材料来源 ${index + 1}`} value={material.sourceId} sources={sources} onChange={(sourceId) => setPatent((current) => ({ ...current, materials: current.materials.map((item) => item.id === material.id ? { ...item, sourceId } : item), manualLocations: current.manualLocations.filter((location) => location.materialId !== material.id) }))} /><label className="text-xs">对照材料来源定位<input aria-label={`对照材料定位 ${index + 1}`} className={control} value={material.locator} onChange={(event) => setPatent((current) => ({ ...current, materials: current.materials.map((item) => item.id === material.id ? { ...item, locator: event.target.value } : item) }))} /></label></div>
          </div>)}
        </section>
      </div> : null}

      {kind === 'trademark' ? <div className="space-y-3" data-testid="ip-trademark-form">{renderTrademarkSide('left', leftTrademark)}{renderTrademarkSide('right', rightTrademark)}</div> : null}

      {kind === 'work' ? <div className="space-y-3" data-testid="ip-work-form">
        <section className={panel}><label className="text-xs font-medium">作品标识<input aria-label="作品标识" className={control} value={work.workId} onChange={(event) => setWork((current) => ({ ...current, workId: event.target.value }))} /></label><p className="mt-2 text-[11px] leading-5 text-stone-500">事件类型必须人工选择。时间以文本原文提交，仅主引擎按既有规则识别显式精度；不会补全月份、日期或时区。</p></section>
        <section className={`${panel} space-y-3`} aria-label="作品事件列表">
          <div className="flex items-center justify-between"><h4 className="text-sm font-semibold">作品事件</h4><button type="button" className={button} onClick={() => setWork((current) => ({ ...current, events: [...current.events, { id: nextId(current.events, 'event'), kind: '', occurredAt: '', capturedAt: '', recordedAt: '', assertionKey: '', description: '', sourceId: '', locator: '' }] }))}>添加作品事件</button></div>
          {work.events.map((event, index) => <article key={event.id} className="rounded border border-stone-200 p-3 dark:border-slate-700">
            <div className="mb-3 flex items-center justify-between"><h5 className="text-xs font-semibold">事件 {index + 1} · {event.id}</h5>{work.events.length > 1 ? <button type="button" className={button} aria-label={`删除作品事件 ${index + 1}`} onClick={() => setWork((current) => ({ ...current, events: current.events.filter((item) => item.id !== event.id) }))}>删除</button> : null}</div>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-xs">事件类型（不自动补全）<select aria-label={`作品事件类型 ${index + 1}`} className={control} value={event.kind} onChange={(change) => setWork((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? { ...item, kind: change.target.value as '' | IpEvidenceEventKind } : item) }))}><option value="">请人工选择事件类型</option>{Object.entries(EVENT_KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <SourceSelect label={`作品事件来源 ${index + 1}`} value={event.sourceId} sources={sources} onChange={(sourceId) => setWork((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? { ...item, sourceId } : item) }))} />
              <label className="text-xs">发生时间原文<input aria-label={`发生时间原文 ${index + 1}`} className={control} value={event.occurredAt} placeholder="原样填写，如 2024、2024-03 或带时区时间" onChange={(change) => setWork((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? { ...item, occurredAt: change.target.value } : item) }))} /></label>
              <label className="text-xs">来源定位<input aria-label={`作品事件定位 ${index + 1}`} className={control} value={event.locator} onChange={(change) => setWork((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? { ...item, locator: change.target.value } : item) }))} /></label>
              <label className="text-xs">捕获时间原文（可选）<input aria-label={`捕获时间原文 ${index + 1}`} className={control} value={event.capturedAt} onChange={(change) => setWork((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? { ...item, capturedAt: change.target.value } : item) }))} /></label>
              <label className="text-xs">记录时间原文（可选）<input aria-label={`记录时间原文 ${index + 1}`} className={control} value={event.recordedAt} onChange={(change) => setWork((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? { ...item, recordedAt: change.target.value } : item) }))} /></label>
              <label className="text-xs">并列主张键（可选）<input aria-label={`并列主张键 ${index + 1}`} className={control} value={event.assertionKey} onChange={(change) => setWork((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? { ...item, assertionKey: change.target.value } : item) }))} /></label>
              <label className="text-xs md:col-span-2">事件说明（可选）<textarea aria-label={`作品事件说明 ${index + 1}`} className={`${control} min-h-16`} value={event.description} onChange={(change) => setWork((current) => ({ ...current, events: current.events.map((item) => item.id === event.id ? { ...item, description: change.target.value } : item) }))} /></label>
            </div>
          </article>)}
        </section>
      </div> : null}

      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs leading-5 text-rose-700 dark:bg-rose-950/30 dark:text-rose-200">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs leading-5 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</p> : null}

      <section className={`${panel} flex flex-wrap items-center gap-2`} aria-label="核查任务操作">
        <button type="button" className={primaryButton} disabled={!canCreate} onClick={() => void runReview()}>{busy === 'review' ? '正在创建任务…' : '启动结构化核查'}</button>
        <button type="button" aria-label="基于当前表单创建修订" className={button} disabled={!canCreate || !selectedReview} onClick={() => void reviseReview()}>{busy === 'revise' ? '正在创建修订…' : selectedReview ? `基于当前表单创建 v${selectedReview.revision + 1} 修订` : '基于当前表单创建修订'}</button>
        <button type="button" aria-label="生成交付文件" className={button} disabled={!canCreate || !selectedReview} onClick={() => void deliverReview()}>{busy === 'delivery' ? '正在创建交付…' : '生成交付文件'}</button>
        <span className="text-[11px] text-stone-500">修订使用当前表单和所选版本的 expectedRevision；不会静默覆盖旧版本。</span>
      </section>

      <section className={`${panel} space-y-3`} aria-label="持久任务与历史结果">
        <div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="text-sm font-semibold">持久任务与历史结果</h3><p className="mt-1 text-[11px] text-stone-500">通过 runtimeGetState / onRuntimeChanged 恢复和刷新；切换标签不会丢失历史。</p></div><label className="min-w-64 text-xs">当前{WORKFLOWS.find((workflow) => workflow.id === kind)?.label}任务<select aria-label="历史核查任务" className={control} value={selectedTask?.id ?? ''} onChange={(event) => setSelectedTaskId(event.target.value)}>{!selectedTask ? <option value="">暂无任务</option> : null}{reviews.map((task) => <option key={task.id} value={task.id}>{task.title} · {TASK_STATUS_LABELS[task.status]}</option>)}</select></label></div>
        {selectedTask ? <div className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70"><strong>{selectedTask.title}</strong><span className="ml-2">{TASK_STATUS_LABELS[selectedTask.status]}</span><span className="ml-2 text-stone-500">{selectedTask.id}{selectedReview ? ` · v${selectedReview.revision} · ${selectedReview.generationId}` : ''}</span>{selectedTask.error ? <p className="mt-1 text-rose-600">{selectedTask.error}</p> : null}</div> : <p className="text-xs text-stone-500">暂无此类持久任务。填写表单并绑定来源后可启动核查。</p>}
        {selectedReview ? <ReviewResultView
          review={selectedReview}
          onOpen={(path, label) => void openFile(path, label)}
          onManualLocation={canCreate && selectedReview.result.kind === 'patent' ? beginManualLocation : undefined}
          manualLocationSlot={manualLocationPanel}
        /> : null}
        {selectedTask && deliveries.length ? <div className="space-y-3">{deliveries.map((task) => {
          const delivery = task.status === 'completed' && isDeliveryResult(task.result) ? task.result : undefined;
          return <section key={task.id} className={panel} aria-label={`交付任务 ${task.id}`} data-testid="ip-delivery-task">
            <h4 className="text-sm font-semibold">交付任务 · {TASK_STATUS_LABELS[task.status]}</h4><p className="mt-1 break-all text-xs text-stone-500">{task.id}{delivery ? ` · v${delivery.record.revision} · ${delivery.record.artifactCount} 项清单产物` : ''}</p>
            {task.error ? <p className="mt-2 text-xs text-rose-600">{task.error}</p> : null}
            {delivery ? <><p className="mt-2 text-xs leading-5 text-stone-600 dark:text-slate-300">{delivery.manifest.disclaimer}</p><div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={button} onClick={() => void openFile(delivery.record.docx.path, 'DOCX')}>打开 DOCX</button>
              <button type="button" className={button} onClick={() => void openFile(delivery.record.pdf.path, 'PDF')}>打开 PDF</button>
              <button type="button" className={button} onClick={() => void openFile(delivery.record.json.path, 'JSON')}>打开 JSON</button>
              <button type="button" className={button} onClick={() => void openFile(delivery.record.archive.path, '完整归档')}>打开完整归档</button>
            </div><p className="mt-2 break-all text-[11px] text-stone-500">{delivery.record.directory}</p></> : null}
          </section>;
        })}</div> : null}
      </section>
    </div>
  );
};

export default IpReviewWorkspace;
