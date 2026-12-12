import type { LegalFieldOverride, LegalSourceDocument, SourcedField } from './types';

const FIELD_LABELS: Record<string, string> = {
  'signed-at': '合同签订日期',
  'subject-matter': '标的物',
  'contract-price': '合同价款',
  'invoice-number': '发票号码',
  'invoice-date': '开票日期',
  'invoice-buyer': '购买方名称',
  'invoice-seller': '销售方名称',
  'invoice-item': '票据项目',
  'invoice-subtotal': '不含税金额',
  'invoice-tax': '税额',
  'invoice-total': '价税合计',
  'invoice-credit-code': '销售方统一社会信用代码',
};

export function legalFieldLabel(fieldId: string): string | undefined {
  return FIELD_LABELS[fieldId];
}

/** Apply only to fields produced by the existing extractors; source text and refs stay immutable. */
export function applyLegalOverrides(fields: SourcedField[], document: LegalSourceDocument, overrides: readonly LegalFieldOverride[]): SourcedField[] {
  for (const override of overrides) {
    if (override.documentId !== document.id) continue;
    let field = fields.find((item) => item.id === override.fieldId);
    if (!field) {
      const label = legalFieldLabel(override.fieldId);
      if (!label) continue;
      field = { id: override.fieldId, label, value: '', status: 'missing', sourceRefs: [] };
      fields.push(field);
    }
    field.value = override.value;
    field.status = 'needs-review';
    field.note = `人工修订：${override.reason}。原始材料及来源定位保持不变，修订值仍需复核。`;
  }
  return fields;
}

export function applyPartyOverride(field: SourcedField, document: LegalSourceDocument, overrides: readonly LegalFieldOverride[]): SourcedField {
  for (const override of overrides) {
    if (override.documentId !== document.id || override.fieldId !== field.id) continue;
    field.value = override.value;
    field.status = 'needs-review';
    field.note = `人工修订：${override.reason}。原始材料及来源定位保持不变，修订值仍需复核。`;
  }
  return field;
}

export function documentNeedsOcrReview(document: LegalSourceDocument): boolean {
  return document.extractionKind === 'image-ocr'
    || Boolean(document.ocrPages?.some((page) => page.method === 'ocr' || page.method === 'failed'));
}
