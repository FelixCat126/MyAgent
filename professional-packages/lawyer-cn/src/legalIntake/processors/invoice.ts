import { addDecimal, compareDecimal, parseDecimal } from '../../shared/decimal';
import type { InvoiceExtraction, LegalFieldOverride, LegalSourceDocument, SourcedField } from '../types';
import { applyLegalOverrides, documentNeedsOcrReview } from '../overrides';
import { fieldFromLine, parseMoney, reviewField } from '../source';

export function processInvoice(document: LegalSourceDocument, overrides: readonly LegalFieldOverride[] = []): InvoiceExtraction {
  const fields = [
    fieldFromLine(document, 'invoice-number', '发票号码', /发票号码\s*[:：]?\s*([0-9A-Z-]{6,})/i),
    fieldFromLine(document, 'invoice-date', '开票日期', /开票日期\s*[:：]?\s*(\d{4}[年./-]\d{1,2}[月./-]\d{1,2}日?)/),
    fieldFromLine(document, 'invoice-buyer', '购买方名称', /(?:购买方|购方|买方)(?:名称)?\s*[:：]\s*([^\s，。；;]+)/),
    fieldFromLine(document, 'invoice-seller', '销售方名称', /(?:销售方|销方|卖方)(?:名称)?\s*[:：]\s*([^\s，。；;]+)/),
    fieldFromLine(document, 'invoice-item', '票据项目', /(?:设备维修费|维修费|修理费|货物名称|项目名称)\s*[:：]\s*([^\n]+)/),
    fieldFromLine(document, 'invoice-subtotal', '不含税金额', /(?:不含税金额|金额)\s*[:：]?\s*[￥¥]?\s*([\d,，]+(?:\.\d{1,2})?)\s*元?/),
    fieldFromLine(document, 'invoice-tax', '税额', /税额\s*[:：]?\s*[￥¥]?\s*([\d,，]+(?:\.\d{1,2})?)\s*元?/),
    fieldFromLine(document, 'invoice-total', '价税合计', /价税合计(?:（小写）)?\s*[:：]?\s*[￥¥]?\s*([\d,，]+(?:\.\d{1,2})?)\s*元?/),
    fieldFromLine(document, 'invoice-credit-code', '销售方统一社会信用代码', /销售方[^\n]*统一社会信用代码\s*[:：]?\s*([0-9A-Z]{18})/i),
  ].filter((field): field is SourcedField => Boolean(field));
  const reviewedFields = fields.map((field) => documentNeedsOcrReview(document) ? reviewField(field, '票据 OCR 字段须对照原图复核') : field);
  applyLegalOverrides(reviewedFields, document, overrides);
  const totalField = reviewedFields.find((field) => field.id === 'invoice-total');
  const totalValue = totalField ? parseMoney(totalField.value) : undefined;
  const subtotal = parseMoney(reviewedFields.find((field) => field.id === 'invoice-subtotal')?.value ?? '');
  const tax = parseMoney(reviewedFields.find((field) => field.id === 'invoice-tax')?.value ?? '');
  let arithmeticWarning: string | undefined;
  if (totalValue && subtotal && tax && compareDecimal(addDecimal(parseDecimal(subtotal), parseDecimal(tax)), parseDecimal(totalValue)) !== 0) arithmeticWarning = `不含税金额 ${subtotal} + 税额 ${tax} 与价税合计 ${totalValue} 不一致`;
  const number = reviewedFields.find((field) => field.id === 'invoice-number')?.value;
  const seller = reviewedFields.find((field) => field.id === 'invoice-seller')?.value;
  const date = reviewedFields.find((field) => field.id === 'invoice-date')?.value;
  const invoiceType = /维修|修理|修复/.test(document.text) ? 'repair' : /设备|货物|采购|货款/.test(document.text) ? 'purchase' : 'other';
  return {
    invoiceType,
    fields: reviewedFields,
    ...(totalField && totalValue ? { total: { id: `amount-${document.id}`, label: '票据价税合计', kind: invoiceType === 'repair' ? 'repair-loss' as const : 'invoice-total' as const, value: totalValue, currency: 'CNY' as const, sourceRefs: totalField.sourceRefs } } : {}),
    ...(arithmeticWarning ? { arithmeticWarning } : {}),
    ...(number ? { duplicateKey: `${number}|${seller ?? ''}|${date ?? ''}` } : {}),
  };
}
