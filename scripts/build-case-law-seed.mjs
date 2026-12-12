import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';

const output = path.join(process.cwd(), 'resources', 'legal-case-law', 'seed-v1.json');
const sources = {
  guiding107: 'https://www.court.gov.cn/shenpan/xiangqing/143372.html',
  guiding17: 'https://www.court.gov.cn/shenpan/xiangqing/6003.html',
  guiding166: 'https://www.court.gov.cn/shenpan/xiangqing/331171.html',
  typicalSale: 'https://www.court.gov.cn/zixun/xiangqing/16210.html',
  typicalPurchase: 'https://www.court.gov.cn/zixun/xiangqing/19202.html',
};

function textOf(html) {
  const document = new JSDOM(html).window.document;
  const body = document.querySelector('.txt_txt') || document.body;
  const normalized = body.innerHTML.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n');
  const holder = document.createElement('div');
  holder.innerHTML = normalized;
  return (holder.textContent || '').split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}
function paragraphs(value) {
  return value.split(/\r?\n+/).map((line) => line.trim()).filter(Boolean);
}
function between(text, start, end) {
  const from = text.indexOf(start);
  if (from < 0) throw new Error(`未找到案例段落起点：${start}`);
  const to = end ? text.indexOf(end, from + start.length) : -1;
  return text.slice(from, to < 0 ? text.length : to).trim();
}
function guidingSections(text) {
  const find = (marker, nextMarkers) => {
    const start = text.indexOf(marker);
    if (start < 0) return '';
    const end = nextMarkers.map((next) => text.indexOf(next, start + marker.length)).filter((index) => index >= 0).sort((a, b) => a - b)[0] ?? text.length;
    return text.slice(start + marker.length, end).replace(/^[：:\s]+/, '').trim();
  };
  return {
    headnotes: paragraphs(find('裁判要点', ['相关法条', '基本案情'])),
    facts: paragraphs(find('基本案情', ['裁判结果'])),
    reasoning: paragraphs(find('裁判理由', ['（生效裁判审判人员'])),
    disposition: paragraphs(find('裁判结果', ['裁判理由'])),
  };
}
function typicalSections(text) {
  const part = (start, end) => {
    const from = text.indexOf(start);
    if (from < 0) return '';
    const to = end ? text.indexOf(end, from + start.length) : -1;
    return text.slice(from + start.length, to < 0 ? text.length : to);
  };
  return {
    headnotes: [],
    facts: paragraphs(part('（一）基本案情', '（二）裁判结果')),
    disposition: paragraphs(part('（二）裁判结果', '（三）典型意义')),
    reasoning: paragraphs(part('（三）典型意义', undefined)),
  };
}
async function fetchText(url) {
  const response = await fetch(url, { headers: { Accept: 'text/html' } });
  if (!response.ok || !response.url.startsWith('https://www.court.gov.cn/')) throw new Error(`官方页面访问失败：${url} (${response.status})`);
  const html = await response.text();
  const text = textOf(html);
  if (text.length < 500 || /哎呀，出错了/.test(text)) throw new Error(`官方页面正文无效：${url}`);
  return text;
}
function base(id, kind, title, url, fullText, extra) {
  return {
    id, kind, title, causeOfAction: 'sale-contract', court: '详见官方原文', officialUrl: url,
    contentHash: createHash('sha256').update(fullText).digest('hex'), capturedAt: Date.parse('2026-10-31T00:00:00Z'),
    sourceVerified: true, fullText, ...extra,
  };
}

const [text107, text17, text166, typicalSaleText, typicalPurchaseText] = await Promise.all(Object.values(sources).map(fetchText));
const case107Text = between(text107, '指导案例107号', undefined);
const case17Text = between(text17, '指导案例17号', undefined);
const case166Text = between(text166, '指导案例166号', undefined);
const typicalSaleCaseText = between(typicalSaleText, '十七、游某诉鸿达公司买卖合同纠纷案', '十八、黄某楼诉李某民间借贷纠纷案');
const typicalPurchaseCaseText = between(typicalPurchaseText, '六、邯郸市金城机电物资有限公司与磁县教育局买卖合同纠纷案', '七、沈阳重型冶矿机械制造公司四厂');

const cases = [
  base('guiding-107', 'guiding', '中化国际（新加坡）有限公司诉蒂森克虏伯冶金产品有限责任公司国际货物买卖合同纠纷案', sources.guiding107, case107Text, {
    caseNumber: '指导案例107号', docket: '（2013）民四终字第35号', court: '最高人民法院', publishedAt: '2019-02-25', decisionAt: '2014-06-30',
    sections: guidingSections(case107Text), transactionType: 'equipment-sale', concepts: ['equipment-sale', 'quality', 'damages', 'payment', 'delivery', 'international-sale', 'fundamental-breach', 'historical-law'], issues: ['quality', 'damages', 'fundamental-breach'],
  }),
  base('guiding-17', 'guiding', '张莉诉北京合力华通汽车服务有限公司买卖合同纠纷案', sources.guiding17, case17Text, {
    caseNumber: '指导案例17号', docket: '（2008）二中民终字第00453号', court: '北京市第二中级人民法院', publishedAt: '2013-11-08', decisionAt: '2008-03-13',
    sections: guidingSections(case17Text), transactionType: 'equipment-sale', concepts: ['equipment-sale', 'quality', 'repair', 'acceptance', 'consumer-vehicle', 'fraud', 'damages', 'actual-payment', 'historical-law'], issues: ['quality', 'repair', 'acceptance', 'fraud'],
  }),
  base('guiding-166', 'guiding', '北京隆昌伟业贸易有限公司诉北京城建重工有限公司合同纠纷案', sources.guiding166, case166Text, {
    caseNumber: '指导案例166号', docket: '（2017）京02民终8676号', court: '北京市第二中级人民法院', publishedAt: '2021-11-09', decisionAt: '2017-10-31',
    sections: guidingSections(case166Text), transactionType: 'unknown', concepts: ['payment', 'damages', 'interest', 'settlement', 'good-faith', 'historical-law'], issues: ['payment', 'interest', 'settlement'],
  }),
  base('typical-sale-equipment', 'typical', '游某诉鸿达公司买卖合同纠纷案', sources.typicalSale, typicalSaleCaseText, {
    sections: typicalSections(typicalSaleCaseText), court: '常德市中级人民法院', extraction: { startMarker: '十七、游某诉鸿达公司买卖合同纠纷案', endMarker: '十八、黄某楼诉李某民间借贷纠纷案', sectionStyle: 'typical' }, transactionType: 'equipment-sale', concepts: ['equipment-sale', 'quality', 'repair', 'damages', 'lost-profit', 'replacement'], issues: ['quality', 'repair', 'lost-profit', 'replacement'],
  }),
  base('typical-purchase-formation', 'typical', '邯郸市金城机电物资有限公司与磁县教育局买卖合同纠纷案', sources.typicalPurchase, typicalPurchaseCaseText, {
    sections: typicalSections(typicalPurchaseCaseText), court: '邯郸市中级人民法院', extraction: { startMarker: '六、邯郸市金城机电物资有限公司与磁县教育局买卖合同纠纷案', endMarker: '七、沈阳重型冶矿机械制造公司四厂', sectionStyle: 'typical' }, transactionType: 'equipment-sale', concepts: ['equipment-sale', 'delivery', 'damages', 'contract-formation', 'tender'], issues: ['delivery', 'damages', 'contract-formation'],
  }),
];
for (const item of cases) {
  if (item.kind === 'guiding' && (!item.caseNumber || !item.sections.headnotes.length || !item.sections.facts.length)) throw new Error(`${item.title} 缺少指导案例结构`);
  if (item.kind === 'guiding' && !item.fullText.includes(item.caseNumber)) throw new Error(`${item.title} 正文缺少编号`);
}
const index = {
  schemaVersion: 1,
  libraryVersion: '2026-10-31-official-seed-v1',
  updatedAt: Date.parse('2026-10-31T00:00:00Z'),
  sources: [
    { id: 'spc-guiding-list', name: '最高人民法院指导案例栏目', officialUrl: 'https://www.court.gov.cn/shenpan/gengduo/77.html', kind: 'index', verifiedAt: Date.parse('2026-10-31T00:00:00Z') },
    { id: 'spc-typical-sale', name: '最高人民法院合同纠纷典型案例', officialUrl: sources.typicalSale, kind: 'typical', verifiedAt: Date.parse('2026-10-31T00:00:00Z') },
    { id: 'spc-typical-purchase', name: '最高人民法院民事商事典型案例', officialUrl: sources.typicalPurchase, kind: 'typical', verifiedAt: Date.parse('2026-10-31T00:00:00Z') },
  ],
  cases,
};
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(output, JSON.stringify(index, null, 2) + '\n', { mode: 0o600 });
console.log(JSON.stringify({ output, cases: cases.map((item) => ({ id: item.id, kind: item.kind, title: item.title, chars: item.fullText.length, headnotes: item.sections.headnotes.length, facts: item.sections.facts.length })) }, null, 2));
