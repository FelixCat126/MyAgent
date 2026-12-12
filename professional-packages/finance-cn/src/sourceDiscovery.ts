import { identifySource, type IdentifiableKind } from './sourceIdentify';

export const FINANCE_SOURCE_DISCOVERY_BOUNDARY = '工作簿发现只根据已授权文件的 Sheet、表头和文件哈希生成未验真草稿建议；确认只回填来源配置，不表示材料验真、计算完成、人工复核或交付许可。';

interface DiscoveredSheet {
  name: string;
  range: string;
  headerRow: number;
  headers: string[];
}

interface DiscoveredFile {
  id: string;
  path: string;
  name: string;
  size: number;
  sha256: string;
  sheets: DiscoveredSheet[];
}

export interface FinanceSourceCandidate {
  candidateId: string;
  sourceId: string;
  fileId: string;
  path: string;
  fileName: string;
  discoverySize: number;
  discoverySha256: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  headerRow: number;
  headers: string[];
  kind: IdentifiableKind | null;
  confidence: number;
  mapping: { columns: Record<string, string> };
  missingFields: string[];
  reason: string;
  verification: 'unverified';
  requiresConfirmation: true;
}

export type FinanceSourceRejectionCode = 'unrecognized' | 'ambiguous' | 'missing-fields' | 'duplicate-file';

export interface FinanceSourceRejection {
  rejectionId: string;
  code: FinanceSourceRejectionCode;
  fileId: string;
  path: string;
  fileName: string;
  discoverySize: number;
  discoverySha256: string;
  /** Sheet-level rejections carry sheet/range; duplicate-file is file-level. */
  sheet?: string;
  range?: string;
  kind: IdentifiableKind | null;
  missingFields: string[];
  duplicateOfFileId?: string;
  reason: string;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const RANGE = /^[A-Z]{1,3}[1-9]\d*:[A-Z]{1,3}[1-9]\d*$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, label: string, maxLength = 4096): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLength) throw new Error(`${label}无效`);
  return value;
}

function discoveredFile(value: unknown): DiscoveredFile {
  if (!isRecord(value) || !ID.test(String(value.id)) || !Number.isSafeInteger(value.size)
    || Number(value.size) <= 0 || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)
    || !Array.isArray(value.sheets) || !value.sheets.length || value.sheets.length > 64) {
    throw new Error('工作簿发现文件身份或 Sheet 清单无效');
  }
  const sheets = value.sheets.map((candidate): DiscoveredSheet => {
    if (!isRecord(candidate) || !Number.isSafeInteger(candidate.headerRow) || Number(candidate.headerRow) < 0
      || !Array.isArray(candidate.headers) || candidate.headers.length > 100
      || candidate.headers.some((header) => typeof header !== 'string' || header.length > 512)) {
      throw new Error('工作簿发现表头结构无效');
    }
    return {
      name: text(candidate.name, 'Sheet 名称', 128),
      range: text(candidate.range, 'Sheet 范围', 64).toUpperCase(),
      headerRow: Number(candidate.headerRow),
      headers: [...candidate.headers] as string[],
    };
  });
  for (const sheet of sheets) {
    if (!RANGE.test(sheet.range) || (sheet.headerRow === 0 && sheet.headers.length > 0)) {
      throw new Error('工作簿发现范围与表头行不一致');
    }
  }
  return {
    id: String(value.id), path: text(value.path, '来源路径'), name: text(value.name, '文件名', 512),
    size: Number(value.size), sha256: value.sha256, sheets,
  };
}

/** openingDebit/openingCredit are discovery aliases; the engine calls them debit/credit. */
function engineField(field: string): string {
  if (field === 'openingDebit') return 'debit';
  if (field === 'openingCredit') return 'credit';
  return field;
}

function requiredMappingFields(kind: IdentifiableKind): string[] {
  switch (kind) {
    case 'accounts': return ['accountCode', 'accountName', 'accountCategory', 'normalDirection', 'auxiliary'];
    case 'opening-balances': return ['accountCode', 'debit', 'credit'];
    case 'vouchers': return ['voucherId', 'lineId', 'date', 'accountCode', 'debit', 'credit'];
    case 'invoice': return ['invoiceNumber', 'amount'];
    case 'bank':
    case 'ledger': return ['amount'];
    case 'prior-period-income': return ['item', 'amount'];
    case 'prior-period-cash-flow': return ['code', 'amount'];
    case 'fixed-assets': return [
      'assetId', 'originalCost', 'residualValue', 'inServiceMonth', 'usefulLifeYears',
      'openingAccumulatedDepreciation', 'openingNetBookValue', 'depreciationMethod',
      'depreciationRounding', 'additionConvention', 'disposalConvention', 'finalPeriodConvention',
      'fixedAssetAccountCode', 'accumulatedDepreciationAccountCode',
    ];
  }
}

/**
 * Pure signed-pack proposal projection for the host's read-only workbook.discover
 * receipt. No table rows, business checkpoint or delivery state are created.
 */
export function identifyFinanceWorkbooks(input: { requestId: string; files: unknown }): {
  output: {
    schemaVersion: 1;
    currentStep: 'source-discovery';
    discoveryOnly: true;
    requestId: string;
    boundary: string;
    candidates: FinanceSourceCandidate[];
    rejectedSources: FinanceSourceRejection[];
  };
  warnings: string[];
} {
  if (!Array.isArray(input.files) || !input.files.length || input.files.length > 64) {
    throw new Error('工作簿识别需要 1–64 份宿主发现回执');
  }
  const files = input.files.map(discoveredFile);
  if (new Set(files.map((file) => file.id)).size !== files.length) throw new Error('工作簿发现文件 ID 不得重复');
  if (files.reduce((total, file) => total + file.sheets.length, 0) > 256) throw new Error('单批工作簿识别最多 256 个 Sheet');
  const candidates: FinanceSourceCandidate[] = [];
  const rejectedSources: FinanceSourceRejection[] = [];
  const firstByDigest = new Map<string, DiscoveredFile>();
  files.forEach((file, fileIndex) => {
    const digest = `${file.size}:${file.sha256}`;
    const duplicateOf = firstByDigest.get(digest);
    if (duplicateOf) {
      rejectedSources.push({
        rejectionId: `REJECTION-${fileIndex + 1}`, code: 'duplicate-file',
        fileId: file.id, path: file.path, fileName: file.name,
        discoverySize: file.size, discoverySha256: file.sha256,
        kind: null, missingFields: [], duplicateOfFileId: duplicateOf.id,
        reason: `与首先选择的文件 ${duplicateOf.name} 内容完全相同；保留首份，本文件不再展开 Sheet 或参与确认`,
      });
      return;
    }
    firstByDigest.set(digest, file);
    file.sheets.forEach((sheet, sheetIndex) => {
      const identified = identifySource({ fileName: file.name, sheetName: sheet.name, headers: sheet.headers });
      const columns = Object.fromEntries(identified.columns.map((column) => [engineField(column.field), column.column]));
      const missingFields = identified.kind
        ? requiredMappingFields(identified.kind).filter((field) => !columns[field])
        : [];
      const rejectionCode: FinanceSourceRejectionCode | undefined = missingFields.length ? 'missing-fields'
        : identified.status === 'ambiguous' ? 'ambiguous'
          : identified.status === 'unrecognized' ? 'unrecognized'
            : undefined;
      const candidate: FinanceSourceCandidate = {
        candidateId: `DISCOVERY-${fileIndex + 1}-${sheetIndex + 1}`,
        sourceId: `SOURCE-${fileIndex + 1}-${sheetIndex + 1}`,
        fileId: file.id,
        path: file.path,
        fileName: file.name,
        discoverySize: file.size,
        discoverySha256: file.sha256,
        sheet: sheet.name,
        range: sheet.range,
        hasHeader: sheet.headerRow > 0,
        headerRow: sheet.headerRow,
        headers: [...sheet.headers],
        kind: identified.kind,
        confidence: identified.confidence,
        mapping: { columns },
        missingFields,
        reason: identified.reason,
        verification: 'unverified',
        requiresConfirmation: true,
      };
      if (rejectionCode) {
        rejectedSources.push({
          rejectionId: `REJECTION-${fileIndex + 1}-${sheetIndex + 1}`, code: rejectionCode,
          fileId: file.id, path: file.path, fileName: file.name,
          discoverySize: file.size, discoverySha256: file.sha256,
          sheet: sheet.name, range: sheet.range, kind: identified.kind, missingFields,
          reason: rejectionCode === 'missing-fields'
            ? `${identified.reason}；运行前需补全：${missingFields.join('、')}`
            : identified.reason,
        });
      } else candidates.push(candidate);
    });
  });
  return {
    output: {
      schemaVersion: 1,
      currentStep: 'source-discovery',
      discoveryOnly: true,
      requestId: input.requestId,
      boundary: FINANCE_SOURCE_DISCOVERY_BOUNDARY,
      candidates,
      rejectedSources,
    },
    warnings: [FINANCE_SOURCE_DISCOVERY_BOUNDARY],
  };
}
