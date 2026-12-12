import rolePackJson from '../role-pack.json';
import type {
  ElementPleading,
  LegalIntakeResult,
  LegalMatterContext,
  LegalPleadingDraftDelivery,
  LegalPleadingPublication,
  LegalPleadingPublicationArtifact,
  PleadingFieldOverride,
  PleadingFieldOverrideInput,
} from './legalIntake/types';
import { fillElementPleading } from './legalPleading/fillPleading';
import { applyPleadingFieldOverrides } from './legalPleading/overrides';
import { pleadingSourceTable, pleadingTemplateData } from './legalPleading/data';
import { fingerprintLegalIntakeResult } from './legalDelivery/fingerprint';
import { legalHomeReviewEntries } from './matters/legal';
import { exactPublicationArtifacts } from './publication';
import type { RolePackManifest } from './rolePack/types';
import { stableStringify } from './shared/stable';
import { HOST_REQUIRED, type EngineRecord, type ExportRequest } from './postDecisionEngine';
import type { PackEngineOutput } from './types';

const ROLE_PACK = rolePackJson as RolePackManifest;
const PLEADING_DOCX_NAME = '买卖合同纠纷要素式起诉状.docx';
const PLEADING_QA_NAME = 'field-sources-qa.json';
const PLEADING_CHECKPOINT_KIND = 'legal-element-pleading';

export interface ElementPleadingDeps {
  buildIntake: (input: EngineRecord) => PackEngineOutput;
  finalizeIntakeResult: (base: LegalIntakeResult) => LegalIntakeResult;
  elementPleadingArtifactRequest: (pleading: ElementPleading) => ExportRequest;
}

interface PleadingComputation {
  result: LegalIntakeResult;
  pleading: ElementPleading;
  templateData: Record<string, string>;
  fieldOverrides: PleadingFieldOverride[];
  sourceFingerprint: string;
  lineageId: string;
  revision: number;
  fromCheckpoint: boolean;
  preserveHistory: boolean;
  sourceKind: 'intake-result' | 'structured-matter' | 'documents';
  warnings: string[];
}

function pleadingMatter(value: unknown): LegalMatterContext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('结构化 matter 必须是完整对象');
  const matter = value as LegalMatterContext;
  if (matter.causeOfAction !== 'sale-contract') throw new Error('仅支持已明确识别为买卖合同纠纷的 matter，拒绝生成其他案由起诉状');
  const arrays = ['sources', 'parties', 'facts', 'amounts', 'contradictions', 'missingItems', 'warnings', 'issues', 'evidence', 'authorities', 'invoices', 'web'] as const;
  if (typeof matter.id !== 'string' || !matter.id.trim() || typeof matter.title !== 'string' || !matter.title.trim()
    || arrays.some((key) => !Array.isArray(matter[key]))) {
    throw new Error('结构化 matter 畸形：缺少案件身份或必要的来源、事实、证据数组');
  }
  return matter;
}

function pleadingIntakeResult(value: unknown): LegalIntakeResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('当前 result 必须是完整 LegalIntakeResult');
  const result = value as LegalIntakeResult;
  pleadingMatter(result.matter);
  if (!result.pleading || !Array.isArray(result.pleading.fields) || !Array.isArray(result.artifacts) || typeof result.summary !== 'string') {
    throw new Error('当前 result 畸形：缺少 pleading、artifacts 或 summary');
  }
  return result;
}

function directPleadingBase(matter: LegalMatterContext, identity: EngineRecord): LegalIntakeResult {
  const rawRevision = identity.revision;
  if (rawRevision !== undefined && (!Number.isSafeInteger(rawRevision) || rawRevision <= 0)) throw new Error('起诉状 revision 必须是正安全整数');
  const revision = rawRevision === undefined ? 1 : Number(rawRevision);
  const lineageId = identity.lineageId ?? 'matter-local-v1';
  if (typeof lineageId !== 'string' || !lineageId.trim() || lineageId.length > 300) throw new Error('起诉状 lineageId 无效');
  return {
    matter,
    pleading: fillElementPleading(matter),
    artifacts: [],
    lineageId,
    revision,
    summary: '',
  };
}

function computePleadingResult(
  base: LegalIntakeResult,
  overrideInput: readonly PleadingFieldOverrideInput[] | undefined,
  finalizeIntakeResult: ElementPleadingDeps['finalizeIntakeResult'],
): { result: LegalIntakeResult; fieldOverrides: PleadingFieldOverride[] } {
  const matter = pleadingMatter(base.matter);
  const generated = fillElementPleading(matter);
  const overridden = applyPleadingFieldOverrides(generated, overrideInput);
  const nextBase: LegalIntakeResult = {
    ...base,
    matter,
    pleading: overridden.pleading,
    fieldOverrides: overridden.fieldOverrides.length ? overridden.fieldOverrides : undefined,
  };
  return { result: finalizeIntakeResult(nextBase), fieldOverrides: overridden.fieldOverrides };
}

function currentPleadingComputation(
  input: EngineRecord,
  rawCheckpoint: EngineRecord | undefined,
  deps: ElementPleadingDeps,
): PleadingComputation {
  const explicitSources = ['result', 'matter', 'documents'].filter((key) => input[key] !== undefined);
  if (explicitSources.length > 1) throw new Error(`pleading.fill 来源互斥，不得同时提供：${explicitSources.join('、')}`);
  const fromCheckpoint = explicitSources.length === 0;
  let currentResult: LegalIntakeResult | undefined;
  let base: LegalIntakeResult;
  let existingOverrides: readonly PleadingFieldOverrideInput[] | undefined = [];
  let sourceKind: PleadingComputation['sourceKind'];
  let warnings: string[] = [];
  if (input.result !== undefined) {
    currentResult = pleadingIntakeResult(input.result);
    base = currentResult;
    existingOverrides = currentResult.fieldOverrides ?? [];
    sourceKind = 'intake-result';
  } else if (input.matter !== undefined) {
    const matter = pleadingMatter(input.matter);
    base = directPleadingBase(matter, input);
    sourceKind = 'structured-matter';
  } else if (input.documents !== undefined) {
    const built = deps.buildIntake(input);
    base = pleadingIntakeResult((built.output as EngineRecord).result);
    sourceKind = 'documents';
    warnings = built.warnings ?? [];
  } else if (rawCheckpoint?.result !== undefined) {
    currentResult = pleadingIntakeResult(rawCheckpoint.result);
    base = currentResult;
    if (rawCheckpoint.fieldOverrides !== undefined && !Array.isArray(rawCheckpoint.fieldOverrides)) {
      throw new Error('checkpoint.fieldOverrides 必须是数组');
    }
    existingOverrides = rawCheckpoint.fieldOverrides ?? currentResult.fieldOverrides ?? [];
    sourceKind = 'intake-result';
  } else if (rawCheckpoint?.matter !== undefined) {
    const matter = pleadingMatter(rawCheckpoint.matter);
    base = directPleadingBase(matter, { ...rawCheckpoint, ...input });
    if (rawCheckpoint.fieldOverrides !== undefined && !Array.isArray(rawCheckpoint.fieldOverrides)) {
      throw new Error('checkpoint.fieldOverrides 必须是数组');
    }
    existingOverrides = rawCheckpoint.fieldOverrides ?? [];
    sourceKind = 'structured-matter';
  } else {
    throw new Error('pleading.fill 需要唯一来源：input.result、input.matter、input.documents 或 checkpoint.result/matter');
  }

  const lineageId = base.lineageId ?? 'matter-local-v1';
  const revision = Number.isSafeInteger(base.revision) && Number(base.revision) > 0 ? Number(base.revision) : 1;
  if (currentResult && input.lineageId !== undefined && input.lineageId !== lineageId) throw new Error('起诉状 lineageId 与当前来源不一致');
  if (currentResult && input.revision !== undefined && input.revision !== revision) throw new Error('起诉状 revision 与当前来源不一致');

  const baseline = computePleadingResult(base, existingOverrides, deps.finalizeIntakeResult);
  const actualCurrentFingerprint = currentResult ? fingerprintLegalIntakeResult(currentResult) : baseline.result.sourceFingerprint;
  if (currentResult?.sourceFingerprint !== undefined && currentResult.sourceFingerprint !== actualCurrentFingerprint) {
    throw new Error('来源案件指纹与当前内容不一致，请重新取得最新修订');
  }
  if (currentResult && baseline.result.sourceFingerprint !== actualCurrentFingerprint) {
    throw new Error('来源案件的 pleading、QA 或 fieldOverrides 与确定性重算结果不一致');
  }
  if (currentResult && input.expectedSourceFingerprint !== undefined && input.expectedSourceFingerprint !== actualCurrentFingerprint) {
    throw new Error('来源案件已变化，请基于最新修订重新生成要素式起诉状');
  }
  if (!currentResult && fromCheckpoint && input.expectedSourceFingerprint !== undefined
    && input.expectedSourceFingerprint !== actualCurrentFingerprint) {
    throw new Error('来源案件已变化，请基于最新修订重新生成要素式起诉状');
  }

  const requested = Object.prototype.hasOwnProperty.call(input, 'fieldOverrides')
    ? input.fieldOverrides as readonly PleadingFieldOverrideInput[]
    : existingOverrides;
  const computed = computePleadingResult(base, requested, deps.finalizeIntakeResult);
  const checkpointMatter = rawCheckpoint?.kind === PLEADING_CHECKPOINT_KIND
    ? rawCheckpoint.result?.matter ?? rawCheckpoint.matter
    : undefined;
  const preserveHistory = fromCheckpoint || Boolean(
    rawCheckpoint?.kind === PLEADING_CHECKPOINT_KIND
    && rawCheckpoint.lineageId === lineageId
    && rawCheckpoint.revision === revision
    && checkpointMatter
    && stableStringify(checkpointMatter) === stableStringify(base.matter)
  );
  if (!fromCheckpoint && !currentResult && input.expectedSourceFingerprint !== undefined
    && input.expectedSourceFingerprint !== computed.result.sourceFingerprint) {
    throw new Error('结构化来源指纹与本次起诉状内容不一致');
  }
  return {
    result: computed.result,
    pleading: computed.result.pleading,
    templateData: pleadingTemplateData(computed.result.pleading),
    fieldOverrides: computed.fieldOverrides,
    sourceFingerprint: computed.result.sourceFingerprint!,
    lineageId,
    revision,
    fromCheckpoint,
    preserveHistory,
    sourceKind,
    warnings,
  };
}

function pleadingCheckpointHistory(rawCheckpoint: EngineRecord | undefined, key: 'deliveryPreparations' | 'publications', use: boolean): EngineRecord[] {
  if (!use || rawCheckpoint?.[key] === undefined) return [];
  if (!Array.isArray(rawCheckpoint[key])) throw new Error(`checkpoint.${key} 必须是数组`);
  return rawCheckpoint[key] as EngineRecord[];
}

function pleadingRuleBasis() {
  return {
    kind: 'rule-free-deterministic' as const,
    reason: '仅对当前买卖合同来源、明确字段覆盖和官方模板占位执行确定性组装；法院、救济、调解与签署缺省均不由系统决定。',
  };
}

function pleadingDraftDelivery(computation: PleadingComputation, generationId: string): LegalPleadingDraftDelivery {
  const ruleBasis = pleadingRuleBasis();
  const classification = { mode: 'draft' as const, testDraft: false as const, readyForFinalDelivery: false as const, ruleBasis };
  const qa = {
    schemaVersion: 1,
    kind: 'legal-element-pleading-field-source-qa',
    generationId,
    sourceFingerprint: computation.sourceFingerprint,
    lineageId: computation.lineageId,
    revision: computation.revision,
    templateId: computation.pleading.templateId,
    templateVersion: computation.pleading.templateVersion,
    fieldOverrides: computation.fieldOverrides,
    fields: computation.pleading.fields,
    issues: computation.pleading.issues,
    templateData: computation.templateData,
  };
  const archiveName = `买卖合同纠纷要素式起诉状-${generationId}.zip`;
  return {
    kind: 'legal-element-pleading-draft',
    generationId,
    lineageId: computation.lineageId,
    revision: computation.revision,
    sourceFingerprint: computation.sourceFingerprint,
    mode: 'draft',
    testDraft: false,
    readyForFinalDelivery: false,
    published: false,
    scope: 'ordinary',
    externalSubmission: false,
    ruleBasis,
    classification,
    archive: {
      name: archiveName,
      entries: [
        { kind: 'artifact-step', stepId: 'documents-render', path: 'artifact', name: PLEADING_DOCX_NAME },
        { kind: 'inline-json', name: PLEADING_QA_NAME, content: qa },
      ],
      manifest: {
        name: 'manifest.json',
        content: {
          schemaVersion: 1,
          kind: 'legal-element-pleading-draft',
          generationId,
          lineageId: computation.lineageId,
          revision: computation.revision,
          sourceFingerprint: computation.sourceFingerprint,
          generatorVersion: `lawyer-cn-pack-${ROLE_PACK.version}`,
          ...classification,
          classification,
          scope: 'ordinary',
          externalSubmission: false,
          template: {
            id: computation.pleading.templateId,
            version: computation.pleading.templateVersion,
            resourcePath: 'resources/legal-forms/sale-contract/complaint-template.docx',
          },
          entries: [PLEADING_DOCX_NAME, PLEADING_QA_NAME],
          issueCount: computation.pleading.issues.length,
        },
      },
    },
  };
}

function pleadingCheckpoint(
  computation: PleadingComputation,
  deliveryPreparations: EngineRecord[],
  publications: EngineRecord[],
  generationId?: string,
): EngineRecord {
  return {
    schemaVersion: 1,
    kind: PLEADING_CHECKPOINT_KIND,
    sourceKind: computation.sourceKind,
    result: computation.result,
    fieldOverrides: computation.fieldOverrides,
    lineageId: computation.lineageId,
    revision: computation.revision,
    sourceFingerprint: computation.sourceFingerprint,
    deliveryPreparations,
    publications,
    ...(generationId !== undefined ? { generationId } : {}),
  };
}

export function fillPleading(
  input: EngineRecord,
  rawCheckpoint: EngineRecord | undefined,
  deps: ElementPleadingDeps,
): PackEngineOutput {
  const computation = currentPleadingComputation(input, rawCheckpoint, deps);
  if (input.mode !== undefined && input.mode !== 'draft') throw new Error('要素式起诉状当前仅允许 mode=draft，不得生成正式交付');
  if (input.testDraft !== undefined && input.testDraft !== false) throw new Error('要素式起诉状不是测试草稿，testDraft 必须为 false');
  if (input.scope !== undefined && input.scope !== 'ordinary') throw new Error('要素式起诉状仅支持 ordinary 草稿范围');
  if (input.externalSubmission !== undefined && input.externalSubmission !== false) throw new Error('要素式起诉状不支持外部提交');
  const deliveryPreparations = pleadingCheckpointHistory(rawCheckpoint, 'deliveryPreparations', computation.preserveHistory);
  const publications = pleadingCheckpointHistory(rawCheckpoint, 'publications', computation.preserveHistory);
  const suppliedGeneration = input.delivery?.generationId !== undefined ? input.delivery.generationId : input.generationId;
  const generationId = suppliedGeneration === undefined ? `pleading-${computation.sourceFingerprint.slice(0, 24)}` : suppliedGeneration;
  if (typeof generationId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(generationId)) {
    throw new Error('要素式起诉状必须提供文件安全的 generationId');
  }
  if ([...deliveryPreparations, ...publications].some((item) => item?.generationId === generationId)) {
    throw new Error('要素式起诉状 generationId 已使用，必须创建新 generation');
  }
  const delivery = pleadingDraftDelivery(computation, generationId);
  const nextPreparations = [...deliveryPreparations, delivery];
  const artifactRequest = deps.elementPleadingArtifactRequest(computation.pleading);
  return {
    output: {
      pleading: computation.pleading,
      templateData: computation.templateData,
      templateResourcePath: artifactRequest.templateResourcePath,
      sourceFingerprint: computation.sourceFingerprint,
      fieldOverrides: computation.fieldOverrides,
      reviewEntries: legalHomeReviewEntries(computation.result),
      reports: {
        fieldSources: pleadingSourceTable(computation.pleading),
        qa: JSON.stringify({ sourceFingerprint: computation.sourceFingerprint, issues: computation.pleading.issues, reviewSummary: computation.result.reviewSummary }, null, 2),
      },
      artifactRequests: [artifactRequest],
      artifactStatus: HOST_REQUIRED,
      delivery,
      externalSubmission: false,
      notice: '仅生成官方要素式起诉状草稿数据、单项 DOCX 渲染请求和本地草稿归档计划；未创建真实文件、未批准正式交付，也未向法院、客户或第三方提交。',
    },
    checkpoint: pleadingCheckpoint(computation, nextPreparations, publications, generationId),
    warnings: [...computation.warnings, '草稿不会因生成 DOCX 或 ZIP 自动成为正式交付；法院、救济、调解、签署及实际提交仍须人工决定。'],
  };
}

export function recordPleadingPublication(
  input: EngineRecord,
  rawCheckpoint: EngineRecord | undefined,
  deps: ElementPleadingDeps,
): PackEngineOutput {
  const computation = currentPleadingComputation({}, rawCheckpoint, deps);
  if (!input || input.published !== true || input.externalSubmission !== false || typeof input.generationId !== 'string') {
    throw new Error('要素式起诉状历史成果需要真实、未外发的宿主发布回执');
  }
  const receiptFingerprint = input.sourceFingerprint ?? input.expectedSourceFingerprint;
  if ((receiptFingerprint !== undefined && receiptFingerprint !== computation.sourceFingerprint)
    || (input.revision !== undefined && (!Number.isSafeInteger(input.revision) || input.revision !== computation.revision))) {
    throw new Error('要素式起诉状发布回执的 sourceFingerprint 或 revision 与当前来源不一致');
  }
  const deliveryPreparations = pleadingCheckpointHistory(rawCheckpoint, 'deliveryPreparations', true);
  const publications = pleadingCheckpointHistory(rawCheckpoint, 'publications', true);
  const plan = deliveryPreparations.find((candidate) => candidate?.generationId === input.generationId);
  if (!plan || plan.kind !== 'legal-element-pleading-draft' || plan.sourceFingerprint !== computation.sourceFingerprint
    || plan.revision !== computation.revision || plan.archive?.manifest?.content?.sourceFingerprint !== computation.sourceFingerprint
    || plan.archive?.manifest?.content?.revision !== computation.revision) {
    throw new Error('要素式起诉状发布回执没有绑定当前来源和 revision 的交付计划');
  }
  if (input.mode !== plan.mode || input.testDraft !== plan.testDraft || input.readyForFinalDelivery !== plan.readyForFinalDelivery
    || stableStringify(input.ruleBasis) !== stableStringify(plan.ruleBasis)
    || stableStringify(input.classification) !== stableStringify(plan.classification)
    || (input.scope !== undefined && input.scope !== plan.scope)) {
    throw new Error('要素式起诉状发布回执的分类、规则依据或范围与当前计划不一致');
  }
  const artifacts = exactPublicationArtifacts(input.artifacts, plan, '要素式起诉状') as unknown as LegalPleadingPublicationArtifact[];
  if (publications.some((item) => item.generationId === input.generationId)) throw new Error('要素式起诉状 generation 已存在于历史成果');
  const publication: LegalPleadingPublication = {
    published: true,
    generationId: input.generationId,
    lineageId: computation.lineageId,
    revision: computation.revision,
    sourceFingerprint: computation.sourceFingerprint,
    mode: 'draft',
    testDraft: false,
    readyForFinalDelivery: false,
    scope: 'ordinary',
    ruleBasis: plan.ruleBasis,
    classification: plan.classification,
    artifacts,
    externalSubmission: false,
  };
  const nextPublications = [...publications, publication];
  return {
    output: {
      publication,
      publications: nextPublications,
      sourceFingerprint: computation.sourceFingerprint,
      revision: computation.revision,
      externalSubmission: false,
      notice: '已按当前草稿计划记录真实本地成果回执；不代表正式交付、法院受理或任何外部提交。',
    },
    checkpoint: pleadingCheckpoint(computation, deliveryPreparations, nextPublications, input.generationId),
  };
}
