import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CaseLawDocument, CaseLawIndex } from './types';

export const OFFICIAL_CASE_HOSTS = new Set(['www.court.gov.cn', 'court.gov.cn', 'gongbao.court.gov.cn', 'wenshu.court.gov.cn']);

export function isOfficialCaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && OFFICIAL_CASE_HOSTS.has(url.hostname.toLowerCase());
  } catch { return false; }
}

export function parseCaseTextSections(text: string): CaseLawDocument['sections'] {
  const markers = ['裁判要点', '基本案情', '裁判结果', '裁判理由'] as const;
  const positions = markers.map((marker) => ({ marker, index: text.indexOf(marker) })).filter((item) => item.index >= 0).sort((a, b) => a.index - b.index);
  const slices = new Map<string, string>();
  for (let index = 0; index < positions.length; index += 1) {
    const current = positions[index];
    const next = positions[index + 1];
    slices.set(current.marker, text.slice(current.index + current.marker.length, next?.index).replace(/^[：:\s]+/, '').trim());
  }
  const paragraphs = (value: string) => value.split(/\r?\n+/).map((item) => item.trim()).filter(Boolean);
  return {
    headnotes: paragraphs(slices.get('裁判要点') ?? ''),
    facts: paragraphs(slices.get('基本案情') ?? (positions.length ? '' : text.slice(0, 4000))),
    reasoning: paragraphs(slices.get('裁判理由') ?? ''),
    disposition: paragraphs(slices.get('裁判结果') ?? ''),
  };
}

export function validateCaseDocument(document: CaseLawDocument): string[] {
  const errors: string[] = [];
  if (!document.id.trim() || !document.title.trim()) errors.push('案例 ID 或案名缺失');
  if (!['guiding', 'gazette', 'typical', 'judgment'].includes(document.kind)) errors.push('案例类型无效');
  if (!isOfficialCaseUrl(document.officialUrl)) errors.push('案例来源不是受支持的官方 HTTPS 域名');
  if (!document.fullText.trim()) errors.push('案例正文为空');
  if (!/^[a-f0-9]{64}$/.test(document.contentHash)) errors.push('案例正文哈希无效');
  if (document.sourceVerified && document.kind === 'guiding' && (!document.caseNumber || !document.sections.headnotes.length || !document.sections.facts.length)) errors.push('指导案例缺少编号、裁判要点或基本案情，不能标为已核验');
  if (document.sourceVerified && document.kind === 'guiding' && !document.fullText.includes(document.caseNumber ?? '')) errors.push('官方正文未包含指导案例编号');
  if (document.sourceVerified && document.kind === 'typical' && (!document.sections.facts.length || !document.sections.reasoning.length)) errors.push('典型案例缺少基本案情或典型意义，不能标为已核验');
  return errors;
}

export function validateCaseLawIndex(index: CaseLawIndex): string[] {
  if (index.schemaVersion !== 1 || !index.libraryVersion.trim() || !Array.isArray(index.cases)) return ['案例索引结构或版本无效'];
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const document of index.cases) {
    if (ids.has(document.id)) errors.push(`案例 ID 重复：${document.id}`);
    ids.add(document.id);
    errors.push(...validateCaseDocument(document).map((error) => `${document.title}：${error}`));
  }
  return errors;
}

export async function loadCaseLawIndex(filePath: string, seedPath?: string): Promise<{ index: CaseLawIndex; warnings: string[] }> {
  const warnings: string[] = [];
  const read = async (candidate: string): Promise<CaseLawIndex> => {
    const index = JSON.parse(await fs.readFile(candidate, 'utf8')) as CaseLawIndex;
    const errors = validateCaseLawIndex(index);
    if (errors.length) throw new Error(errors.join('；'));
    return index;
  };
  try { return { index: await read(filePath), warnings }; }
  catch (error) {
    if (!seedPath) throw error;
    warnings.push(`案例索引不可用，已使用内置只读种子库：${error instanceof Error ? error.message : String(error)}`);
    return { index: await read(seedPath), warnings };
  }
}

export async function saveCaseLawIndex(filePath: string, index: CaseLawIndex): Promise<void> {
  const errors = validateCaseLawIndex(index);
  if (errors.length) throw new Error(errors.join('；'));
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(index, null, 2), { mode: 0o600 });
    await fs.rename(temporary, filePath);
  } finally { await fs.rm(temporary, { force: true }).catch(() => undefined); }
}

export function caseContentHash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
