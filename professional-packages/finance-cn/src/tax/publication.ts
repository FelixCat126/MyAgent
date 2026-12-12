import { cloneTaxJson } from './normalize';
import { stableTaxJson } from './fingerprint';
import type { TaxEngineCheckpoint, TaxPublication } from './types';

const SHA256 = /^[a-f0-9]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function artifactKind(name: string): TaxPublication['artifacts'][number]['kind'] {
  if (name.endsWith('.xlsx')) return 'workbook';
  if (name.endsWith('.docx') || name.endsWith('.md')) return 'explanation';
  if (name.endsWith('.pdf')) return 'document';
  if (name === 'manifest.json') return 'manifest';
  if (name.endsWith('.zip')) return 'archive';
  if (name.endsWith('.json')) return 'run';
  return 'other';
}

/** Only a real host receipt matching the current plan can append publication history. */
export function recordTaxPublication(checkpoint: TaxEngineCheckpoint, receipt: unknown): TaxEngineCheckpoint {
  if (!isRecord(receipt) || receipt.published !== true || receipt.externalSubmission !== false
    || typeof receipt.generationId !== 'string' || !receipt.generationId || !Array.isArray(receipt.artifacts)) {
    throw new Error('税务历史成果需要真实、未外发的宿主发布回执');
  }
  const plan = checkpoint.deliveryPreparations.at(-1);
  if (!plan || plan.generationId !== receipt.generationId || plan.lineageId !== checkpoint.lineageId
    || plan.revision !== checkpoint.revision || plan.requestId !== checkpoint.requestId) {
    throw new Error('税务发布回执必须与当前计划、generation、lineage 和 revision 一致');
  }
  if (checkpoint.publications.some((item) => item.generationId === receipt.generationId)) {
    throw new Error(`generationId 已存在税务历史成果：${receipt.generationId}`);
  }
  if (receipt.mode !== plan.mode || receipt.testDraft !== plan.testDraft
    || receipt.readyForFinalDelivery !== plan.readyForFinalDelivery
    || stableTaxJson(receipt.ruleBasis) !== stableTaxJson(plan.ruleBasis)
    || stableTaxJson(receipt.classification) !== stableTaxJson(plan.classification)) {
    throw new Error('税务发布回执的交付分类与当前计划不一致');
  }
  const expectedNames = new Set([
    ...plan.archive.entries.map((entry) => entry.name),
    plan.archive.manifest.name,
    plan.archive.name,
  ]);
  if (!receipt.artifacts.length) throw new Error('税务发布回执没有实际成果文件');
  const seen = new Set<string>();
  const artifacts = receipt.artifacts.map((value) => {
    if (!isRecord(value) || typeof value.name !== 'string' || !expectedNames.has(value.name)
      || typeof value.path !== 'string' || !value.path || typeof value.type !== 'string' || !value.type
      || !Number.isSafeInteger(value.size) || Number(value.size) < 0
      || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256) || seen.has(value.name)) {
      throw new Error('税务发布回执包含未知、重复或无效的文件元数据');
    }
    seen.add(value.name);
    return {
      kind: artifactKind(value.name), name: value.name, path: value.path,
      type: value.type, size: Number(value.size), sha256: value.sha256,
    };
  });
  for (const name of expectedNames) {
    if (!seen.has(name)) throw new Error(`税务发布回执缺少计划成果：${name}`);
  }
  const publication: TaxPublication = {
    published: true,
    generationId: plan.generationId,
    lineageId: plan.lineageId,
    revision: plan.revision,
    mode: plan.mode,
    testDraft: plan.testDraft,
    readyForFinalDelivery: plan.readyForFinalDelivery,
    ruleBasis: cloneTaxJson(plan.ruleBasis),
    classification: cloneTaxJson(plan.classification),
    externalSubmission: false,
    artifacts,
  };
  const next = cloneTaxJson(checkpoint);
  next.publications = [...next.publications, publication];
  return next;
}
