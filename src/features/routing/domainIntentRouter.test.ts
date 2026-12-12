import { describe, expect, it } from 'vitest';
import { detectProfessionalDomainIntent } from './domainIntentRouter';
import { formatConversationMarkdown } from '../export/conversationExport';

describe('domainIntentRouter & conversationExport', () => {
  it('routes queries accurately to all 4 official 2.0 professional packs', () => {
    expect(detectProfessionalDomainIntent('请按三步法帮我分析发明专利独立权利要求的创造性')?.packId).toBe('ip-cn');
    expect(detectProfessionalDomainIntent('帮我解读这篇RCT医学论文并做Kaplan-Meier生存分析')?.packId).toBe('medical-research-cn');
    expect(detectProfessionalDomainIntent('公司违法解除劳动合同，帮我算2N经济补偿和加班费')?.packId).toBe('lawyer-cn');
    expect(detectProfessionalDomainIntent('帮我算今年企业所得税汇算清缴和研发费用加计扣除')?.packId).toBe('finance-cn');
    expect(detectProfessionalDomainIntent('今天天气怎么样')).toBeNull();
  });

  it('formats conversation export with clean metadata header and numbered turns', () => {
    const md = formatConversationMarkdown({
      title: '专利撰写讨论',
      messages: [
        { role: 'user', content: '起草液冷板权利要求书' },
        { role: 'assistant', content: '1. 一种动力电池液冷板...' },
      ],
    }, '2026-12-12T03:00:00.000Z');
    expect(md).toContain('# 专利撰写讨论');
    expect(md).toContain('MyAgent v1.4.5');
    expect(md).toContain('## 1. 用户');
    expect(md).toContain('## 2. 助手');
  });
});
