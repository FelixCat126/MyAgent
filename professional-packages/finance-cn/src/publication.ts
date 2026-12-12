import { cloneFinanceJson } from './checkpoint';
import { canonical } from './stable';
import type {
  FinanceEngineCheckpoint,
  FinancePublication,
  FinancePublishedArtifact,
} from './engine-types';

const SHA256 = /^[a-f0-9]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function artifactKind(name: string): FinancePublishedArtifact['kind'] {
  if (name.endsWith('.xlsx')) return 'workbook';
  if (name.endsWith('.docx') || name.endsWith('.pdf')) return 'explanation';
  if (name === 'run.json') return 'run';
  if (name === 'manifest.json') return 'manifest';
  if (name.endsWith('.zip')) return 'archive';
  throw new Error(`发布成果类型不受支持：${name}`);
}

/** Only a trusted host publish receipt can add a publication; plans remain non-evidence. */
export function recordFinancePublication(
  checkpoint: FinanceEngineCheckpoint,
  receipt: unknown,
): FinanceEngineCheckpoint {
  if (!isRecord(receipt) || receipt.published !== true || receipt.externalSubmission !== false
    || typeof receipt.generationId !== 'string' || !receipt.generationId || !Array.isArray(receipt.artifacts)) {
    throw new Error('历史成果需要真实、未外发的宿主发布回执');
  }
  const plan = checkpoint.deliveryPreparations.at(-1);
  if (!plan || plan.generationId !== receipt.generationId || plan.lineageId !== checkpoint.lineageId
    || plan.revision !== checkpoint.revision || plan.sourceRequestId !== checkpoint.requestId) {
    throw new Error('发布回执必须与当前交付计划、generation、lineage 和 revision 一致');
  }
  const declared: unknown = plan.archive.manifest.content.classification;
  if (!isRecord(declared) || !isRecord(declared.ruleBasis)) {
    throw new Error('最新交付计划缺少显式 delivery classification');
  }
  if (declared.mode !== plan.mode || declared.testDraft !== plan.testDraft
    || declared.scope !== plan.scope || declared.resultFingerprint !== plan.resultFingerprint
    || declared.readyForFinalDelivery !== (!plan.testDraft && plan.review.readyForFinalDelivery)
    || plan.archive.manifest.content.mode !== plan.mode
    || plan.archive.manifest.content.testDraft !== plan.testDraft
    || plan.archive.manifest.content.scope !== plan.scope
    || plan.archive.manifest.content.resultFingerprint !== plan.resultFingerprint
    || canonical(declared.ruleBasis) !== canonical(plan.archive.manifest.content.ruleBasis)
    || typeof declared.ruleBasis.kind !== 'string'
    || !['rule-free-deterministic', 'signed-rule-resources'].includes(declared.ruleBasis.kind)) {
    throw new Error('最新交付计划的 mode/scope/fingerprint/classification 内部不一致');
  }
  if (receipt.mode !== plan.mode || receipt.testDraft !== plan.testDraft
    || (receipt.scope !== undefined && receipt.scope !== plan.scope)
    || (receipt.resultFingerprint !== undefined && receipt.resultFingerprint !== plan.resultFingerprint)) {
    throw new Error('发布回执 mode/scope/fingerprint 必须与最新交付计划一致');
  }
  if (receipt.readyForFinalDelivery !== undefined
    && receipt.readyForFinalDelivery !== declared.readyForFinalDelivery) {
    throw new Error('发布回执 readyForFinalDelivery 必须与最新交付计划一致');
  }
  if (receipt.classification !== undefined) {
    if (!isRecord(receipt.classification)
      || receipt.classification.mode !== declared.mode
      || receipt.classification.testDraft !== declared.testDraft
      || (receipt.classification.scope !== undefined && receipt.classification.scope !== declared.scope)
      || (receipt.classification.resultFingerprint !== undefined && receipt.classification.resultFingerprint !== declared.resultFingerprint)
      || receipt.classification.readyForFinalDelivery !== declared.readyForFinalDelivery
      || !isRecord(receipt.classification.ruleBasis)
      || canonical(receipt.classification.ruleBasis) !== canonical(declared.ruleBasis)) {
      throw new Error('发布回执 classification 必须与最新交付计划一致');
    }
  }
  if (checkpoint.publications.some((item) => item.generationId === receipt.generationId)) {
    throw new Error(`generationId 已存在历史成果：${receipt.generationId}`);
  }
  if (!receipt.artifacts.length) throw new Error('发布回执没有实际成果文件');
  const artifacts = receipt.artifacts.map((value) => {
    if (!isRecord(value) || typeof value.name !== 'string' || !value.name
      || typeof value.path !== 'string' || !value.path || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)
      || !Number.isSafeInteger(value.size) || Number(value.size) < 0
      || typeof value.type !== 'string' || !value.type) {
      throw new Error('发布回执包含无效文件名称、路径、大小、类型或 SHA-256');
    }
    return {
      kind: artifactKind(value.name),
      name: value.name,
      path: value.path,
      size: Number(value.size),
      type: value.type,
      sha256: value.sha256,
    };
  });
  const expectedNames = [
    ...plan.archive.entries.map((entry) => entry.name),
    plan.archive.manifest.name,
    plan.archive.name,
  ];
  const actualNames = artifacts.map((artifact) => artifact.name);
  const expectedNameSet = new Set(expectedNames);
  const actualNameSet = new Set(actualNames);
  if (expectedNameSet.size !== expectedNames.length || actualNameSet.size !== actualNames.length
    || actualNames.length !== expectedNames.length
    || expectedNames.some((name) => !actualNameSet.has(name))
    || actualNames.some((name) => !expectedNameSet.has(name))) {
    throw new Error('发布回执必须精确覆盖计划内 document、workbook、run、manifest 和 ZIP，名称不得缺失、计划外或重复');
  }
  const publication: FinancePublication = {
    published: true,
    generationId: receipt.generationId,
    lineageId: checkpoint.lineageId,
    revision: checkpoint.revision,
    mode: plan.mode,
    testDraft: plan.testDraft,
    scope: plan.scope,
    resultFingerprint: plan.resultFingerprint,
    artifacts,
  };
  const next = cloneFinanceJson(checkpoint);
  next.publications = [...next.publications, publication];
  return next;
}
