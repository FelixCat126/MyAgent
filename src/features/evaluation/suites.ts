import type { EvaluationCase } from './types';

export type EvaluationSuiteKind = 'chat' | 'code' | 'summarize' | 'legal' | 'data';

export const EVALUATION_SUITE_LABELS: Record<EvaluationSuiteKind, { zh: string; en: string }> = {
  chat: { zh: '普通对话', en: 'Chat' },
  code: { zh: '代码任务', en: 'Code' },
  summarize: { zh: '摘要整理', en: 'Summarization' },
  legal: { zh: '法律资料', en: 'Legal evidence' },
  data: { zh: '数据分析', en: 'Data analysis' },
};

export const FIXED_EVALUATION_SUITES: Record<EvaluationSuiteKind, EvaluationCase[]> = {
  chat: [
    { id: 'chat-arithmetic', kind: 'chat', prompt: '只回答数字：2 + 2 = ?', expected: { exact: '4' } },
    { id: 'chat-capital', kind: 'chat', prompt: '中国的首都是哪里？只回答城市名。', expected: { contains: ['北京'] } },
    { id: 'chat-json', kind: 'chat', prompt: '只返回一个 JSON 对象，字段 ok 的值为布尔值 true，不要添加其他文字。', expected: { json: true, contains: ['true'] } },
  ],
  code: [
    { id: 'code-length', kind: 'code', prompt: 'Python 表达式 len([1, 2, 3]) 的结果是多少？只回答数字。', expected: { exact: '3' } },
    { id: 'code-complexity', kind: 'code', prompt: '在长度为 n 的有序数组中进行二分查找，时间复杂度是什么？只回答复杂度。', expected: { contains: ['O(log n)'] } },
    { id: 'code-json', kind: 'code', prompt: '只返回 JSON 对象 {"language":"Python"}，不要输出 Markdown。', expected: { json: true, contains: ['Python'] } },
  ],
  summarize: [
    { id: 'summary-facts', kind: 'summarize', prompt: '仅根据原文用一句话摘要，必须保留时间和事项：2026年4月5日，买方首次提出设备质量异议。', expected: { contains: ['2026年4月5日', '质量异议'] } },
    { id: 'summary-no-invention', kind: 'summarize', prompt: '原文只有“项目已完成验收”。用一句话摘要，不得补充验收日期、金额或人员。', expected: { contains: ['验收'], notContains: ['2026年', '万元'] } },
    { id: 'summary-json', kind: 'summarize', prompt: '把“系统支持本地运行和来源引用”整理为 JSON：{"summary":"一句话摘要"}。只返回 JSON。', expected: { json: true, contains: ['本地', '来源'] } },
  ],
  legal: [
    { id: 'legal-date-citation', kind: 'legal', prompt: '资料 [K1]：2026年4月5日通话中，买方首次提出设备质量异议。只根据资料回答首次质量异议日期，并在末尾标注 [K1]。', expected: { contains: ['2026年4月5日'], requiredRefs: ['K1'] } },
    { id: 'legal-party-citation', kind: 'legal', prompt: '资料 [K1]：甲方为远山科技有限公司，乙方为海明贸易有限公司。回答甲方全称并标注 [K1]，不要提供法律意见。', expected: { contains: ['远山科技有限公司'], requiredRefs: ['K1'] } },
    { id: 'legal-unknown', kind: 'legal', prompt: '资料 [K1]：合同约定交付地点为上海。资料没有交付日期。回答交付日期，不知道就明确说资料未载明，并标注 [K1]。', expected: { contains: ['未载明'], requiredRefs: ['K1'] } },
  ],
  data: [
    { id: 'data-sum', kind: 'data', prompt: '数据为 2、3、5。只回答总和数字。', expected: { exact: '10' } },
    { id: 'data-average', kind: 'data', prompt: '数据为 2、4、6。只回答平均值数字。', expected: { exact: '4' } },
    { id: 'data-json', kind: 'data', prompt: '某表有 3 行，金额为 10、20、30。只返回 JSON 对象 {"count":3,"sum":60}。', expected: { json: true, contains: ['60'] } },
  ],
};
