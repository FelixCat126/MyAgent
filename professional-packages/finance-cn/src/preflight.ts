import { createFinanceCheckpoint, materializeFinanceCheckpoint, validateFinanceSourceInputs } from './checkpoint';
import type { FinanceEngineCheckpoint, FinanceEngineInput, FinanceEngineOutputData } from './engine-types';
import { textCompare } from './stable';

export interface FinancePreflightEngineOutput {
  output: Omit<FinanceEngineOutputData, 'result' | 'delivery' | 'issues' | 'reviewSummary'>;
  warnings: string[];
}

export const FINANCE_PREFLIGHT_BOUNDARY = '受理预检只返回脱敏来源概况、聚合计数、静态问题代码和守恒状态，不表示对账或结账完成、材料验真、人工复核、正式报表或交付许可。';

function fail(code: string): never {
  throw new Error(code);
}

function preflightCounts(checkpoint: FinanceEngineCheckpoint): FinancePreflightEngineOutput {
  const reconciliation = checkpoint.reconciliation;
  if (!reconciliation) return fail('FINANCE_PREFLIGHT_CONTENT_ERROR');
  const sourceSummaries = checkpoint.sources.map((source) => ({
    id: source.id,
    kind: source.kind,
    recordCount: source.normalized?.records.length ?? 0,
  })).sort((left, right) => textCompare(left.id, right.id));
  const issueCounts = new Map<string, number>();
  for (const issue of reconciliation.exceptions) issueCounts.set(issue.code, (issueCounts.get(issue.code) ?? 0) + 1);
  const conservationValues = [
    reconciliation.periodConservation?.invoice.conserved,
    reconciliation.periodConservation?.bank.conserved,
    checkpoint.accountingClose?.conserved,
    checkpoint.accountingClose?.fixedAssets?.conserved,
  ].filter((value): value is boolean => typeof value === 'boolean');
  const conserved = conservationValues.filter(Boolean).length;
  const countByKind = (kind: string) => checkpoint.sources.filter((source) => source.kind === kind)
    .reduce((total, source) => total + (source.normalized?.records.length ?? 0), 0);
  return {
    output: {
      schemaVersion: 1,
      currentStep: 'preflight',
      preflightOnly: true,
      boundary: FINANCE_PREFLIGHT_BOUNDARY,
      sources: sourceSummaries,
      counts: {
        sources: sourceSummaries.length,
        records: sourceSummaries.reduce((total, source) => total + source.recordCount, 0),
        invoices: countByKind('invoice'),
        bankTransactions: countByKind('bank'),
        ledgerEntries: countByKind('ledger'),
        accounts: countByKind('accounts'),
        openingBalances: countByKind('opening-balances'),
        voucherLines: countByKind('vouchers'),
        fixedAssetCards: countByKind('fixed-assets'),
        fixedAssetEvents: countByKind('fixed-asset-events'),
        issues: reconciliation.exceptions.length,
      },
      issueCounts: [...issueCounts.entries()].sort(([left], [right]) => textCompare(left, right))
        .map(([code, count]) => ({ code, count })),
      conservation: {
        checks: conservationValues.length,
        conserved,
        failed: conservationValues.length - conserved,
        allConserved: conservationValues.length > 0 && conserved === conservationValues.length,
      },
      contentReviewRequired: true,
    },
    warnings: [FINANCE_PREFLIGHT_BOUNDARY],
  };
}

/** Content preflight returns no business checkpoint or detailed report projection. */
export function preflightFinance(raw: FinanceEngineInput, rawCheckpoint?: FinanceEngineCheckpoint): FinancePreflightEngineOutput {
  if (rawCheckpoint !== undefined) return fail('FINANCE_PREFLIGHT_CHECKPOINT_FORBIDDEN');
  if (raw.operation !== 'run' || raw.action !== 'finance-preflight') return fail('FINANCE_PREFLIGHT_OPERATION_INVALID');
  const sourceKinds = new Set((raw.sources ?? []).map((source) => source.kind));
  const closeKinds = ['accounts', 'opening-balances', 'vouchers'] as const;
  const hasCloseSources = closeKinds.some((kind) => sourceKinds.has(kind));
  if (hasCloseSources && !closeKinds.every((kind) => sourceKinds.has(kind))) {
    return fail('FINANCE_PREFLIGHT_CLOSE_SOURCES_REQUIRED');
  }
  if (hasCloseSources && !raw.closePolicy) return fail('FINANCE_PREFLIGHT_CLOSE_POLICY_REQUIRED');
  if (!hasCloseSources && raw.closePolicy) return fail('FINANCE_PREFLIGHT_CLOSE_POLICY_WITHOUT_SOURCES');

  try {
    validateFinanceSourceInputs(raw.sources ?? []);
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (/provenance|SHA-256|size|授权路径/.test(message)) return fail('FINANCE_PREFLIGHT_SOURCE_PROVENANCE_ERROR');
    if (/TablePreview|TableCell|totalRows|公式|截断|表格/.test(message)) return fail('FINANCE_PREFLIGHT_SOURCE_TABLE_ERROR');
    if (/不支持列映射/.test(message)) return fail('FINANCE_PREFLIGHT_SOURCE_MAPPING_FIELD_UNSUPPORTED');
    if (/必须映射/.test(message)) return fail('FINANCE_PREFLIGHT_SOURCE_MAPPING_REQUIRED');
    if (/固定方向必须为/.test(message)) return fail('FINANCE_PREFLIGHT_SOURCE_FIXED_DIRECTION_INVALID');
    if (/必须且只能使用方向列或固定方向之一/.test(message)) {
      const kind = /^(invoice|bank|ledger)/.exec(message)?.[1];
      const flags = /columns\.direction=(true|false).*mapping\.direction=(true|false)/.exec(message);
      return fail(`FINANCE_PREFLIGHT_SOURCE_DIRECTION_XOR_${(kind ?? 'unknown').toUpperCase()}_${flags?.[1] ?? 'unknown'}_${flags?.[2] ?? 'unknown'}`);
    }
    if (/不得把多个权威字段映射到同一列/.test(message)) return fail('FINANCE_PREFLIGHT_SOURCE_MAPPING_DUPLICATE');
    return fail('FINANCE_PREFLIGHT_SOURCE_MAPPING_ERROR');
  }
  let created: FinanceEngineCheckpoint;
  try {
    created = createFinanceCheckpoint(raw);
  } catch {
    return fail('FINANCE_PREFLIGHT_SOURCE_CONFIGURATION_ERROR');
  }
  try {
    return preflightCounts(materializeFinanceCheckpoint(created));
  } catch (error) {
    if (error instanceof Error && /^FINANCE_PREFLIGHT_/.test(error.message)) throw error;
    const message = error instanceof Error ? error.message : '';
    if (/方向|Direction|direction/.test(message)) return fail('FINANCE_PREFLIGHT_CONTENT_DIRECTION_ERROR');
    if (/Column mapping|列映射/.test(message)) {
      const column = /Column mapping ([A-Za-z]+)=([A-Z]{1,3})/.exec(message);
      return fail(`FINANCE_PREFLIGHT_CONTENT_COLUMN_${column?.[1] ?? 'UNKNOWN'}_${column?.[2] ?? 'UNKNOWN'}`);
    }
    if (/CNY|amount|金额/.test(message)) return fail('FINANCE_PREFLIGHT_CONTENT_AMOUNT_ERROR');
    if (/期间|opening|openingEvidence/.test(message)) return fail('FINANCE_PREFLIGHT_CONTENT_PERIOD_ERROR');
    if (/凭证|科目|现金|报表|账龄|closePolicy/.test(message)) return fail('FINANCE_PREFLIGHT_CONTENT_CLOSE_ERROR');
    return fail('FINANCE_PREFLIGHT_CONTENT_ERROR');
  }
}
