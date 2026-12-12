import type { ContractDispositionInput } from '../src/contractDisposition';
import type { SemanticDiffResult } from '../src/semanticDiff/types';

export const CONTRACT_SECRET = 'CONTRACT-ORIGINAL-SECRET';
export const LAWYER_SECRET = 'LAWYER-INTERNAL-REASON-SECRET';
export const REVIEWER_SECRET = 'LAWYER-REVIEWER-SECRET';

export function emptyContractDiff(leftPath = '/fixture/contract.docx', rightPath = leftPath): SemanticDiffResult {
  return {
    leftPath,
    rightPath,
    clauses: [],
    changes: [],
    tables: [],
    files: [],
    issues: [],
    warnings: [],
    incomplete: false,
    summary: {
      clausesAdded: 0, clausesDeleted: 0, clausesModified: 0, semanticChanges: 0,
      tableCellChanges: 0, fileChanges: 0, errors: 0, reviews: 0, warnings: 0,
    },
    disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。',
  };
}

export function contractDispositionInput(): ContractDispositionInput {
  const path = '/fixture/contract.docx';
  return {
    schemaVersion: 1,
    document: {
      id: 'contract-document-1', name: 'contract.docx', kind: 'contract', path,
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 4096, sha256: 'a'.repeat(64),
      text: [
        '设备采购合同', '买方：远山制造有限公司', '卖方：华辰设备有限公司',
        '交付方式：卖方应于2026年3月20日前交付并安装调试。',
        `验收方式：${CONTRACT_SECRET}连续运行测试后由双方验收。`,
        '质量异议：买方应在发现质量问题后15日内提出。',
        '付款方式：合同签订后支付预付款，验收后支付尾款。',
        '违约责任：违约方应赔偿实际损失。',
        '解除合同：符合约定解除条件时可以解除。',
        '争议解决与管辖：向有管辖权的人民法院起诉。',
      ].join('\n'),
      extractionKind: 'docx', truncated: false, warnings: [],
    },
    diff: emptyContractDiff(path),
    playbookId: 'equipment-sale',
    dispositions: [],
  };
}
