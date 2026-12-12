import { createHash } from 'node:crypto';
import type { AuthoritySourceSnapshot } from '../../src/features/legalPro/research';
import type { LegalAuthority } from '../../src/features/legalPro/types';

const NPC_HOST = 'flk.npc.gov.cn';

async function readCappedText(response: Response, cap: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > cap) {
      await reader.cancel().catch(() => undefined);
      throw new Error('官方来源页面超过 2 MB，已停止读取');
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export function npcIdentifier(sourceUri: string): string | null {
  const url = new URL(sourceUri);
  if (url.hostname.toLowerCase() !== NPC_HOST) return null;
  const direct = url.searchParams.get('id') ?? url.searchParams.get('bbbs');
  if (direct && /^[a-f0-9]{32}$/i.test(direct)) return direct;
  if (url.pathname !== '/detail2.html') return null;
  try {
    const legacy = Buffer.from(decodeURIComponent(url.search.slice(1)), 'base64').toString('utf8');
    return /^[a-f0-9]{32}$/i.test(legacy) ? legacy : null;
  } catch { return null; }
}

function assertNpcResponse(response: Response): void {
  if (!response.url) return;
  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== 'https:' || finalUrl.hostname.toLowerCase() !== NPC_HOST) throw new Error('国家法律法规数据库响应重定向到了非官方地址');
}

/** Pure network helper: importing it never registers Electron IPC or reads app state. */
export async function fetchNpcAuthority(authority: LegalAuthority, signal: AbortSignal): Promise<AuthoritySourceSnapshot> {
  const id = npcIdentifier(authority.sourceUri);
  if (!id) throw new Error('国家法律法规数据库链接缺少有效法规 ID');
  const headers = { Accept: 'application/json,text/plain,*/*', Referer: 'https://flk.npc.gov.cn/' };
  const detailResponse = await fetch(`https://${NPC_HOST}/law-search/search/flfgDetails?bbbs=${encodeURIComponent(id)}`, { signal, redirect: 'follow', headers });
  assertNpcResponse(detailResponse);
  const detailText = await readCappedText(detailResponse, 2_000_000);
  if (!detailResponse.ok) throw new Error(`官方元数据访问失败（HTTP ${detailResponse.status}）`);
  const detail = JSON.parse(detailText) as { code?: number; data?: { title?: string; sxrq?: string; sxx?: number } };
  if (detail.code !== 200 || !detail.data) throw new Error('官方来源未返回有效法规元数据');

  const hitResponse = await fetch('https://flk.npc.gov.cn/law-search/search/hitDisplay', {
    method: 'POST', signal, redirect: 'follow',
    headers: { ...headers, 'Content-Type': 'application/json;charset=utf-8' },
    body: JSON.stringify({ bbbs: id, searchContent: authority.quotedText, searchType: 1, searchRange: 2 }),
  });
  assertNpcResponse(hitResponse);
  const hitText = await readCappedText(hitResponse, 2_000_000);
  if (!hitResponse.ok) throw new Error(`官方正文访问失败（HTTP ${hitResponse.status}）`);
  const hit = JSON.parse(hitText) as { code?: number; data?: { contentHitDisplay?: unknown } };
  if (hit.code !== 200) throw new Error('官方来源未返回有效正文检索结果');
  const snippets = Array.isArray(hit.data?.contentHitDisplay) ? hit.data.contentHitDisplay.filter((item): item is string => typeof item === 'string') : [];
  return {
    ok: true,
    status: 200,
    text: snippets.join('\n'),
    checkedAt: Date.now(),
    contentHash: createHash('sha256').update(detailText).update('\n').update(hitText).digest('hex'),
    sourceTitle: detail.data.title ?? '',
    effectiveDate: detail.data.sxrq ?? '',
    current: detail.data.sxx === 3,
    finalUrl: hitResponse.url || undefined,
  };
}
