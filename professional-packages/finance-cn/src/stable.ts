import type { FinanceRunResult } from './engine-types';
import type { FinanceOpeningEvidence, FinanceOpeningItem } from './types';

export function textCompare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((entry) => canonical(entry)).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
}

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
] as const;

function utf8Bytes(value: string): number[] {
  const bytes: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    let code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const low = value.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low & 0x3ff);
        index += 1;
      }
    }
    if (code <= 0x7f) bytes.push(code);
    else if (code <= 0x7ff) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code <= 0xffff) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return bytes;
}

function sha256(value: string): string {
  const bytes = utf8Bytes(value);
  const bitLength = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const high = Math.floor(bitLength / 0x100000000);
  const low = bitLength >>> 0;
  for (let shift = 24; shift >= 0; shift -= 8) bytes.push((high >>> shift) & 0xff);
  for (let shift = 24; shift >= 0; shift -= 8) bytes.push((low >>> shift) & 0xff);
  const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const words = new Array<number>(64);
  const rotate = (word: number, bits: number): number => (word >>> bits) | (word << (32 - bits));
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      const at = offset + index * 4;
      words[index] = ((bytes[at]! << 24) | (bytes[at + 1]! << 16) | (bytes[at + 2]! << 8) | bytes[at + 3]!) >>> 0;
    }
    for (let index = 16; index < 64; index += 1) {
      const a = words[index - 15]!;
      const b = words[index - 2]!;
      const s0 = rotate(a, 7) ^ rotate(a, 18) ^ (a >>> 3);
      const s1 = rotate(b, 17) ^ rotate(b, 19) ^ (b >>> 10);
      words[index] = (words[index - 16]! + s0 + words[index - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = hash as [number, number, number, number, number, number, number, number];
    for (let index = 0; index < 64; index += 1) {
      const s1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choose = (e & f) ^ (~e & g);
      const first = (h + s1 + choose + SHA256_K[index]! + words[index]!) >>> 0;
      const s0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const second = (s0 + majority) >>> 0;
      h = g; g = f; f = e; e = (d + first) >>> 0; d = c; c = b; b = a; a = (first + second) >>> 0;
    }
    const current = [a, b, c, d, e, f, g, h];
    for (let index = 0; index < 8; index += 1) hash[index] = (hash[index]! + current[index]!) >>> 0;
  }
  return hash.map((word) => word.toString(16).padStart(8, '0')).join('');
}

/** Fixed-size domain-separated SHA-256; sensitive canonical JSON is never exposed as the fingerprint. */
export function boundedFingerprint(value: unknown, domain: string): string {
  const serialized = canonical({ domain, value });
  if (serialized.length > 2_000_000) throw new Error('fingerprint 输入超过 2,000,000 字符安全上限');
  return sha256(serialized);
}

export function financeResultFingerprint(result: FinanceRunResult): string {
  return boundedFingerprint({
    requestId: result.requestId,
    title: result.title,
    lineageId: result.lineageId,
    revision: result.revision,
    parentRequestId: result.parentRequestId,
    sources: result.sources,
    reconciliation: result.reconciliation,
    accountingClose: result.accountingClose,
    financialManagement: result.financialManagement,
    warnings: result.warnings,
    amountOverrides: result.amountOverrides,
    mappingOverrides: result.mappingOverrides,
    manualAllocations: result.manualAllocations,
    sourceRevisions: result.sourceRevisions,
    pendingActions: result.pendingActions,
    closeAdjustments: result.closeAdjustments,
    reviewDecisions: result.reviewDecisions,
    issues: result.issues,
    reviewSummary: result.reviewSummary,
  }, 'finance-cn-result-v1');
}

/** Derive a complete opening draft from a public result; sealed checkpoints are never read. */
export function deriveFinanceOpening(previous: FinanceRunResult): {
  openingEvidence: FinanceOpeningEvidence;
  openingItems: FinanceOpeningItem[];
} {
  if (!previous.resultFingerprint || !previous.reconciliation.period || !previous.reconciliation.closingItems) {
    throw new Error('上一结果缺少期间、期末项目或权威 fingerprint，不能形成期初草稿');
  }
  const openingEvidence: FinanceOpeningEvidence = {
    period: previous.reconciliation.period,
    lineageId: previous.lineageId,
    revision: previous.revision,
    resultFingerprint: previous.resultFingerprint,
    closingItems: previous.reconciliation.closingItems.map((item) => ({ ...item })),
  };
  const openingItems = previous.reconciliation.closingItems.map((closing): FinanceOpeningItem => {
    const record = closing.kind === 'invoice'
      ? previous.reconciliation.invoices.find((item) => item.id === closing.recordId)
      : previous.reconciliation.bankTransactions.find((item) => item.id === closing.recordId);
    if (!record) throw new Error(`上一期末项 ${closing.id} 缺少完整原业务记录`);
    return {
      kind: closing.kind,
      record: { ...record },
      amount: closing.amount,
      carriedFrom: {
        periodId: previous.reconciliation.period!.id,
        lineageId: previous.lineageId,
        revision: previous.revision,
        closingItemId: closing.id,
      },
    };
  });
  return { openingEvidence, openingItems };
}
