import type { LegalMaterialKind } from './types';

/** Pure classification after a host has safely extracted text. */
export function classifyLegalDocument(name: string, text: string, extractionKind: string): LegalMaterialKind {
  if (/发票号码|价税合计|开票日期|销售方|购买方/.test(text) || /发票|票据|invoice/i.test(name)) return 'invoice';
  if (/合同|协议|买方|卖方|采购|购销/.test(text) || /合同|协议|contract/i.test(name)) return 'contract';
  return extractionKind === 'image-ocr' ? 'invoice' : 'other-document';
}
