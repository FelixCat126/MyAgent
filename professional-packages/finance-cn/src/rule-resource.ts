import type { FinanceClosePolicy } from './accounting-types';
import type {
  FinanceHostRuleResource,
  FinanceSignedRuleResourceBasis,
} from './engine-types';
import { canonical } from './stable';

const FORBIDDEN_RESOURCE_KEYS = new Set([
  'company', 'companyCode', 'counterparty', 'customer', 'supplier', 'invoice', 'invoices', 'bankTransactions',
  'voucherId', 'voucherLines', 'documentId', 'openingBalances', 'sources', 'sourceId', 'sourcePath',
  'originalPath', 'snapshotPath', 'reviewDecisions', 'reviewHistory', 'reviewer', 'reason', 'note',
]);

function assertNoBusinessDetail(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const entry of value) assertNoBusinessDetail(entry);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_RESOURCE_KEYS.has(key)) throw new Error(`财务规则资源不得包含业务、身份、来源或复核字段 ${key}`);
    assertNoBusinessDetail(child);
  }
}

/** Collection order is authoritative for aging, cash-flow and statement presentation. */
export function canonicalFinanceClosePolicy(policy: FinanceClosePolicy): string {
  return canonical(policy);
}

export function assertFinanceRuleResourceBinding(
  closePolicy: FinanceClosePolicy | undefined,
  basis: FinanceSignedRuleResourceBasis | undefined,
  hostResource: FinanceHostRuleResource | undefined,
  asOf: string,
): void {
  if (!closePolicy) throw new Error('final 期末交付需要完整结账来源和 closePolicy；纯对账仅可交付草稿');
  if (!basis || basis.kind !== 'signed-rule-resources' || basis.asOf !== asOf || basis.resources.length !== 1) {
    throw new Error('final 必须提供与期末日期一致的唯一聚合签名规则描述符');
  }
  if (!hostResource) throw new Error('final 缺少 pack.resource.read 注入的真实宿主规则资源');
  const descriptor = basis.resources[0]!;
  if (hostResource.ruleSetId !== descriptor.ruleSetId || hostResource.relativePath !== descriptor.relativePath
    || hostResource.sha256 !== descriptor.sha256 || hostResource.content.ruleSetId !== descriptor.ruleSetId) {
    throw new Error('宿主财务规则资源身份、路径或 SHA-256 与聚合描述符不一致');
  }
  if (!Number.isSafeInteger(hostResource.size) || hostResource.size <= 0) throw new Error('宿主财务规则资源大小无效');
  assertNoBusinessDetail(hostResource.content);
  const resourcePolicy = hostResource.content.closePolicy;
  if (!resourcePolicy || canonicalFinanceClosePolicy(closePolicy) !== canonical(resourcePolicy)) {
    throw new Error('聚合规则资源与实际期末结账的完整计算语义不一致');
  }
}
