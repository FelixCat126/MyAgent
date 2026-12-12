export interface LegalFormTemplate {
  id: string;
  name: string;
  causeOfAction: 'sale-contract';
  version: string;
  kind: 'official' | 'generic';
  resourcePath?: string;
  officialSourceUrl?: string;
  description: string;
}

export const SALE_CONTRACT_PLEADING_TEMPLATE: LegalFormTemplate = {
  id: 'sale-contract-elements-2025',
  name: '民事起诉状（买卖合同纠纷）',
  causeOfAction: 'sale-contract',
  version: '2025-07-14',
  kind: 'official',
  resourcePath: 'resources/legal-forms/sale-contract/complaint-template.docx',
  officialSourceUrl: 'https://www.gdqyfy.gov.cn/qyzynet/ssws/16811.jhtml',
  description: '最高人民法院、司法部、中华全国律师协会推广示范文本；使用清远市中级人民法院发布的 DOCX 空白起诉状部分。',
};

export function selectPleadingTemplate(causeOfAction: string): LegalFormTemplate {
  if (causeOfAction !== 'sale-contract') throw new Error('当前材料尚不足以匹配买卖合同纠纷要素式起诉状，请先补充合同关系依据');
  return SALE_CONTRACT_PLEADING_TEMPLATE;
}
