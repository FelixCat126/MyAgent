import type { ContractExtraction, LegalFieldOverride, LegalParty, LegalSourceDocument, SourcedField } from '../types';
import { applyLegalOverrides, applyPartyOverride, documentNeedsOcrReview } from '../overrides';
import { fieldFromLine, lineMatch, missingField, parseMoney, reviewField, sourcedField } from '../source';

const BUYER = /^(?:买方|甲方|采购方|买受人)(?:（[^）]+）)?\s*[:：]\s*([^\s，。；;]+)/;
const SELLER = /^(?:卖方|乙方|供货方|出卖人)(?:（[^）]+）)?\s*[:：]\s*([^\s，。；;]+)/;

function clause(document: LegalSourceDocument, id: string, label: string, pattern: RegExp): SourcedField | undefined {
  const found = lineMatch(document, pattern);
  if (!found) return undefined;
  return sourcedField(document, id, label, found.line, found.line, `L${found.lineNumber}`, 'needs-review', '条款含义及适用仍须结合全文复核');
}

export function processContract(document: LegalSourceDocument, overrides: readonly LegalFieldOverride[] = []): ContractExtraction {
  const review = documentNeedsOcrReview(document) || document.truncated;
  const buyerName = fieldFromLine(document, 'buyer-name', '买方名称', BUYER);
  const sellerName = fieldFromLine(document, 'seller-name', '卖方名称', SELLER);
  const parties: LegalParty[] = [
    { id: 'buyer', name: buyerName ?? missingField('buyer-name', '买方名称', '【待补充买方完整名称】', '未在合同中定位买方全称') },
    { id: 'seller', name: sellerName ?? missingField('seller-name', '卖方名称', '【待补充卖方完整名称】', '未在合同中定位卖方全称') },
  ];
  for (const party of parties) {
    const prefix = party.id === 'buyer' ? '(?:买方|甲方|采购方|买受人)' : '(?:卖方|乙方|供货方|出卖人)';
    party.creditCode = fieldFromLine(document, `${party.id}-credit-code`, `${party.id === 'buyer' ? '买方' : '卖方'}统一社会信用代码`, new RegExp(`${prefix}[^\\n]*统一社会信用代码\\s*[:：]\\s*([0-9A-Z]{18})`, 'i'));
    party.address = fieldFromLine(document, `${party.id}-address`, `${party.id === 'buyer' ? '买方' : '卖方'}地址`, new RegExp(`${prefix}[^\\n]*(?:地址|住所地)\\s*[:：]\\s*([^\\n，。；;]+)`));
    party.legalRepresentative = fieldFromLine(document, `${party.id}-representative`, `${party.id === 'buyer' ? '买方' : '卖方'}法定代表人`, new RegExp(`${prefix}[^\\n]*法定代表人\\s*[:：]\\s*([^\\s，。；;]+)`));
    party.contact = fieldFromLine(document, `${party.id}-contact`, `${party.id === 'buyer' ? '买方' : '卖方'}联系方式`, new RegExp(`${prefix}[^\\n]*(?:联系方式|联系电话)\\s*[:：]\\s*([0-9+\\-— ]{5,25})`));
    if (review) {
      party.name = reviewField(party.name, '合同来自 OCR 或存在截断，主体必须对照原件复核');
      for (const key of ['creditCode', 'address', 'legalRepresentative', 'contact'] as const) if (party[key]) party[key] = reviewField(party[key]!, 'OCR 字段需对照原件复核');
    }
  }
  const fields = [
    fieldFromLine(document, 'signed-at', '合同签订日期', /(?:签订日期|签署日期|签订时间)\s*[:：]?\s*(\d{4}[年./-]\d{1,2}[月./-]\d{1,2}日?)/),
    fieldFromLine(document, 'subject-matter', '标的物', /(?:标的物|设备名称|货物名称|产品名称)(?:及规格)?\s*[:：]\s*([^\n，。；;]+)/),
    fieldFromLine(document, 'contract-price', '合同价款', /(?:合同总价|合同价款|总价款|含税总价)\s*[:：]?\s*(?:人民币)?[￥¥]?\s*([\d,，]+(?:\.\d{1,2})?)\s*元?/),
  ].filter((field): field is SourcedField => Boolean(field));
  const price = fields.find((field) => field.id === 'contract-price');
  if (price && !parseMoney(price.value)) price.status = 'conflict';
  const clauses = [
    clause(document, 'delivery', '交付', /交付方式|交货方式|交付期限|交货期限|供货期限/),
    clause(document, 'acceptance', '验收', /验收方式|验收标准|验收程序|检验方式|质量验收/),
    clause(document, 'quality-objection', '质量异议', /质量异议|质量问题|异议期限/),
    clause(document, 'payment', '付款', /付款|支付|货款/),
    clause(document, 'breach', '违约责任', /违约责任|违约金|赔偿/),
    clause(document, 'termination', '解除', /解除合同|合同解除|解除权/),
    clause(document, 'jurisdiction', '争议解决与管辖', /管辖|人民法院|仲裁委员会/),
  ].filter((field): field is SourcedField => Boolean(field));
  const contractType = /设备|机器|生产线/.test(document.text) ? 'equipment-sale' : /买卖|采购|购销|买方|卖方/.test(document.text) ? 'sale' : 'unknown';
  for (const party of parties) {
    applyPartyOverride(party.name, document, overrides);
    for (const key of ['creditCode', 'address', 'legalRepresentative', 'contact'] as const) if (party[key]) applyPartyOverride(party[key]!, document, overrides);
  }
  applyLegalOverrides(fields, document, overrides);
  return { contractType, parties, fields, clauses };
}
