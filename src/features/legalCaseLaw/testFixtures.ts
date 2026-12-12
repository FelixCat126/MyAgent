import type { CaseLawDocument } from './types';
import { caseContentHash, parseCaseTextSections } from './indexStore';

export function syntheticCase(document: Partial<CaseLawDocument> & Pick<CaseLawDocument, 'id' | 'title' | 'kind' | 'transactionType' | 'concepts' | 'issues' | 'fullText'>): CaseLawDocument {
  return {
    causeOfAction: 'sale-contract', court: '最高人民法院', officialUrl: 'https://www.court.gov.cn/test/case', contentHash: caseContentHash(document.fullText), capturedAt: 1, sourceVerified: true,
    sections: parseCaseTextSections(document.fullText), ...document,
  };
}

export const CASE_RANKING_FIXTURES: CaseLawDocument[] = [
  syntheticCase({
    id: 'equipment-quality', kind: 'guiding', title: '测试设备质量争议指导案例', caseNumber: '指导案例测试1号', transactionType: 'equipment-sale', concepts: ['equipment-sale', 'quality', 'acceptance', 'quality-objection', 'repair', 'damages'], issues: ['quality', 'acceptance', 'quality-objection'],
    fullText: '指导案例测试1号 裁判要点 设备不符合技术标准且买方及时提出质量异议时，应结合验收、维修及实际损失确定责任。基本案情 买方采购设备后出现故障并支付维修费。',
  }),
  syntheticCase({
    id: 'real-estate', kind: 'guiding', title: '测试房屋买卖指导案例', caseNumber: '指导案例测试2号', transactionType: 'real-estate', concepts: ['real-estate', 'payment', 'termination'], issues: ['payment', 'termination'],
    fullText: '指导案例测试2号 裁判要点 房屋买卖合同解除及付款责任。基本案情 买受人购买商品房后发生争议。',
  }),
  syntheticCase({
    id: 'equipment-typical', kind: 'typical', title: '测试设备验收典型案例', transactionType: 'equipment-sale', concepts: ['equipment-sale', 'quality', 'acceptance'], issues: ['quality', 'acceptance'],
    fullText: '典型案例 裁判要点 设备验收与质量责任需要结合合同和检测材料。基本案情 买卖双方对设备验收产生争议。',
    sections: { headnotes: [], facts: ['买卖双方对设备验收产生争议。'], reasoning: ['设备验收与质量责任需要结合合同和检测材料。'], disposition: [] },
  }),
];
