import { LEGAL_AUTHORITIES } from '../../legalPro/research';
import type { LegalSourceDocument, WebExtraction } from '../types';
import { sourcedField } from '../source';
import { parseAbsoluteUrl } from '../../shared/url';

export function processWeb(document: LegalSourceDocument): WebExtraction {
  const host = document.sourceUrl ? parseAbsoluteUrl(document.sourceUrl)?.hostname ?? '' : '';
  const officialLaw = host === 'flk.npc.gov.cn' || host === 'www.gov.cn';
  const court = host === 'www.court.gov.cn' || /法院|裁判文书/.test(document.text.slice(0, 1000));
  const sourceType = officialLaw ? 'official-law' : court ? 'court' : /评论|观点|作者|自媒体/.test(document.text.slice(0, 800)) ? 'commentary' : 'evidence';
  const title = document.name.replace(/\.[^.]+$/, '') || document.sourceUrl || '网页材料';
  const firstLine = document.text.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length >= 20 && !/浏览器|Edge|Chrome|JavaScript|IE以外|请开启|下载客户端/i.test(line)) ?? '';
  const fields = firstLine ? [sourcedField(document, 'web-excerpt', '网页核心摘录', firstLine, firstLine, '网页正文', 'needs-review', '网页事实及证明目的须结合原始页面和形成过程复核')] : [];
  const authorities = officialLaw && /ff808081729d1efe01729d50b5c500bf|ff808181729d1efe01729d50b5c500bf|ZmY4MDgxODE3MjlkMWVmZTAxNzI5ZDUwYjVjNTAwYmY/i.test(document.sourceUrl ?? '')
    ? LEGAL_AUTHORITIES.map((authority) => ({ ...authority }))
    : [];
  return { title, sourceType, fields, authorities };
}
