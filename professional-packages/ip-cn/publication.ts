import { IP_CN_CHECKPOINT_VERSION, IP_CN_PACK_ID, type IpCnCheckpoint, type IpCnPublication } from './api';
import { canonicalJson } from './src/engine/fingerprint';

const SHA256 = /^[a-f0-9]{64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function artifactKind(name: string): IpCnPublication['artifacts'][number]['kind'] {
  if (name.endsWith('.docx') || name.endsWith('.md')) return 'explanation';
  if (name.endsWith('.pdf')) return 'document';
  if (name === 'manifest.json') return 'manifest';
  if (name.endsWith('.zip')) return 'archive';
  if (name.endsWith('.json')) return 'run';
  return 'other';
}

/** Read the latest generation from canonical history, with legacy singular-checkpoint compatibility. */
export function latestIpCnDeliveryPreparation(checkpoint: IpCnCheckpoint) {
  return checkpoint.deliveryPreparations?.at(-1) ?? checkpoint.deliveryPreparation;
}

/** Append only a host-confirmed receipt bound to the latest immutable document model. */
export function recordIpCnPublication(checkpoint: IpCnCheckpoint, receipt: unknown): IpCnCheckpoint {
  if (checkpoint.schemaVersion !== IP_CN_CHECKPOINT_VERSION || checkpoint.packId !== IP_CN_PACK_ID) {
    throw new Error('checkpoint 版本或 packId 不匹配');
  }
  const preparation = latestIpCnDeliveryPreparation(checkpoint);
  if (!preparation) throw new Error('发布历史缺少当前交付文档模型');
  if (!isRecord(receipt) || receipt.published !== true || receipt.externalSubmission !== false
    || receipt.generationId !== preparation.generationId || !Array.isArray(receipt.artifacts)) {
    throw new Error('知识产权历史成果需要与当前 generation 一致的真实宿主发布回执');
  }
  if ((checkpoint.publications ?? []).some((item) => item.generationId === preparation.generationId)) {
    throw new Error(`generationId 已存在知识产权历史成果：${preparation.generationId}`);
  }
  if (receipt.mode !== preparation.mode || receipt.testDraft !== preparation.testDraft
    || receipt.readyForFinalDelivery !== preparation.readyForFinalDelivery
    || canonicalJson(receipt.ruleBasis) !== canonicalJson(preparation.ruleBasis)
    || canonicalJson(receipt.classification) !== canonicalJson(preparation.classification)) {
    throw new Error('知识产权发布回执的交付分类与当前文档模型不一致');
  }
  const requiredNames = new Set([
    ...preparation.artifacts.map((artifact) => artifact.relativePath),
    'manifest.json',
    'ip-cn-delivery.zip',
  ]);
  const seen = new Set<string>();
  const artifacts = receipt.artifacts.map((value) => {
    if (!isRecord(value) || typeof value.name !== 'string' || !value.name || seen.has(value.name)
      || typeof value.path !== 'string' || !value.path || typeof value.type !== 'string' || !value.type
      || !Number.isSafeInteger(value.size) || Number(value.size) < 0
      || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) {
      throw new Error('知识产权发布回执包含重复或无效的文件元数据');
    }
    seen.add(value.name);
    return {
      kind: artifactKind(value.name), name: value.name, path: value.path,
      type: value.type, size: Number(value.size), sha256: value.sha256,
    };
  });
  if (!artifacts.length) throw new Error('知识产权发布回执没有实际成果文件');
  for (const name of requiredNames) {
    if (!seen.has(name)) throw new Error(`知识产权发布回执缺少计划成果：${name}`);
  }
  const publication: IpCnPublication = {
    published: true,
    generationId: preparation.generationId,
    sourceFingerprint: preparation.sourceFingerprint,
    revision: preparation.revision,
    ...(preparation.responseBinding ? { responseBinding: clone(preparation.responseBinding) } : {}),
    mode: preparation.mode,
    testDraft: preparation.testDraft,
    readyForFinalDelivery: preparation.readyForFinalDelivery,
    classification: clone(preparation.classification),
    externalSubmission: false,
    artifacts,
  };
  return {
    ...clone(checkpoint),
    publications: [...(checkpoint.publications ?? []), publication],
  };
}
