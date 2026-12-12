import type { Locale } from '../i18n/types';
import type { FileInfo, KnowledgeEmbedConfig, Message } from '../types';
import { createAgentCancelledError } from './browser/agentBrowserController';
import {
  expandTopicSynonyms,
  extractLocalSearchQuery,
  localSearchResultLooksEmpty,
  looksLikeLocalFileAgentRequest,
  looksLikeLocalImageFindRequest,
  parseMaxImageAttachCount,
  userRequestsExcerpt,
} from './localFileIntent';
import { executeAgentLocalTool, findLocalImagesByKeyword } from './tools/localTools';
import type { AgentLocalToolContext } from './tools/localTools';
import { needsWebAgentWorkflow } from './webBrowseIntent';

const MCP_LIST_TIMEOUT_MS = 5000;

export function assertAgentNotCancelled(shouldCancel?: () => boolean): void {
  if (shouldCancel?.()) throw createAgentCancelledError();
}

export async function listConnectedMcpToolDescriptions(shouldCancel?: () => boolean): Promise<string[]> {
  const state = await window.electron.runtimeGetState();
  assertAgentNotCancelled(shouldCancel);
  const connections = state.connections.filter((c) => c.enabled && c.status === 'connected');
  const settled = await Promise.allSettled(
    connections.map(async (connection) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const tools = await Promise.race([
          window.electron.runtimeListTools(connection.id),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('MCP 列工具超时')), MCP_LIST_TIMEOUT_MS);
          }),
        ]);
        return tools.map((tool) =>
          JSON.stringify({ connectionId: connection.id, name: tool.name, description: tool.description, inputSchema: tool.inputSchema, readOnly: tool.readOnly })
        );
      } finally {
        clearTimeout(timer);
      }
    })
  );
  assertAgentNotCancelled(shouldCancel);
  return settled.flatMap((result, index) => {
    if (result.status === 'fulfilled') return result.value;
    console.warn('[Agent MCP tools]', connections[index]?.name, result.reason instanceof Error ? result.reason.message : String(result.reason));
    return [];
  });
}

function pickBestCachedToolBody(cache: Map<string, string>): string | null {
  for (const prefix of ['web_eval:', 'web_read:', 'web_open:'] as const) {
    for (const [sig, body] of [...cache.entries()].reverse()) {
      if (sig.startsWith(prefix) && body.trim()) return body;
    }
  }
  return null;
}

export function buildAgentExhaustedDisplay(
  cache: Map<string, string>,
  locale: Locale
): string {
  const body = pickBestCachedToolBody(cache);
  if (!body) {
    return locale === 'en'
      ? 'Local agent reached the maximum tool rounds. Please try a simpler request.'
      : '本机 Agent 已达到工具调用轮次上限，请简化问题后重试。';
  }
  const trimmed = body.slice(0, 3500);
  return locale === 'en'
    ? `Tool round limit reached; below is the latest page data already fetched (duplicate steps were skipped):\n\n${trimmed}`
    : `已达工具轮次上限；以下为已获取的页面信息（重复操作已跳过）：\n\n${trimmed}`;
}

export function buildUserTaskAnchor(userText: string, locale: Locale): Message {
  const isExcerpt = userRequestsExcerpt(userText);
  const isLocalImageFind = looksLikeLocalImageFindRequest(userText);
  const isWebWorkflow = needsWebAgentWorkflow(userText);
  const webWorkflowStrict =
    locale === 'en'
      ? '\nWEB TASK: The system may have already web_opened the page — do NOT repeat web_open for the same URL. ' +
        'Call each distinct tool at most once; after web_read/web_eval succeeds, answer in plain language — no more tool JSON.'
      : '\n【网页任务】系统可能已预先打开页面，禁止对同一 URL 重复 web_open。' +
        '每种不同工具最多调用一次；web_read/web_eval 已有结果后必须用自然语言回答，禁止再循环输出相同 JSON。';
  const excerptStrict =
    locale === 'en'
      ? '\nEXCERPT MODE: Output ONLY the original sentence/snippet you copy from the file. ' +
        'No commentary, no evaluation, no suggestion, no improvement, no summary, no headline, ' +
        'no preface, no "this passage describes...", no quotes around the snippet — just the raw sentence.'
      : '\n【摘录模式】只输出你从原文中复制出的那一句/那一段，**禁止**任何评价、点评、建议、改进、总结、解释、引言、说明、加引号、"这段描述…"之类的前后语。' +
        '只输出那一句原文本身，整条消息长度应≤所要求的字数。';
  const imageFindStrict =
    locale === 'en'
      ? '\nLOCAL IMAGE FIND: Search existing photos on disk with local_search mode "image". ' +
        'Do NOT call AI image generation. Images found will be attached automatically; reply briefly (one sentence).'
      : '\n【本机找图】用户要的是磁盘里**已有**的照片，请用 local_search 且 mode 设为 image 检索；' +
        '禁止 AI 生图/绘制。命中的图片会自动贴到回复里，你只需用一句话说明找到了几张。';

  return {
    id: `agent-task-${Date.now()}`,
    role: 'system',
    content:
      locale === 'en'
        ? `[Current task — answer ONLY this request]\n${userText}\n` +
          'Do not continue unrelated topics from earlier chat. Use local_search/local_read tool results; ' +
          'if excerpting, quote ≤30 Chinese chars from the file you actually read.' +
          (isExcerpt ? excerptStrict : '') +
          (isLocalImageFind ? imageFindStrict : '') +
          (isWebWorkflow ? webWorkflowStrict : '')
        : `【当前任务——仅回答以下请求，勿续写无关话题】\n${userText}\n` +
          '先前对话若与本轮检索无关请忽略。须基于 local_search / local_read 工具结果作答；' +
          '若用户要求摘录，只能引用你实际读到的文件原文，且不超过 30 字。' +
          (isExcerpt ? excerptStrict : '') +
          (isLocalImageFind ? imageFindStrict : '') +
          (isWebWorkflow ? webWorkflowStrict : ''),
    timestamp: Date.now(),
    model: 'agent-task',
  };
}

export function toolResultMessage(toolName: string, body: string): Message {
  return {
    id: `agent-tool-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    role: 'system',
    content: `【工具 ${toolName} 结果】\n${body}`,
    timestamp: Date.now(),
    model: 'agent-tool',
  };
}

function autoSearchSystemMessage(
  query: string,
  body: string,
  locale: Locale,
  candidateDirs?: string
): Message {
  const empty = localSearchResultLooksEmpty(body);
  const candidateBlock = candidateDirs
    ? locale === 'en'
      ? `\n\n[System pre-listed candidate directories — pick a likely file and call local_read with the FULL "~/Documents/..." path. Do NOT ask the user.]\n${candidateDirs}`
      : `\n\n【系统已预先列出候选目录——请挑选最可能命中的文件，直接用 \`~/Documents/...\` 完整路径 local_read，禁止再向用户要文档名】\n${candidateDirs}`
    : '';
  const emptyHint = empty
    ? locale === 'en'
      ? '\n\nNo direct filename hits. Use the candidate directories above; pick the most relevant file (e.g. matching topic synonyms) and call local_read. Only after that, if still empty, say you could not find it.'
      : '\n\n文件名检索未命中：请从上面列出的候选目录中挑选最相关的文件（例如同义词命中、目录名相关）调用 local_read 读取正文，仍找不到再说明未找到。'
    : '';

  return {
    id: `agent-auto-search-${Date.now()}`,
    role: 'system',
    content:
      locale === 'en'
        ? `[System ran local_search]\nQuery: ${query}\n${body}\n\nAnswer the user from these hits. Do NOT ask for filenames or uploads.${candidateBlock}${emptyHint}`
        : `【系统已自动执行 local_search】\n查询：${query}\n${body}\n\n请直接根据以上结果回答用户，禁止再要求提供文档名或上传文件。${candidateBlock}${emptyHint}`,
    timestamp: Date.now(),
    model: 'agent-auto-search',
  };
}

export async function runAutoSearch(
  userText: string,
  ctx: AgentLocalToolContext,
  embed: KnowledgeEmbedConfig | null,
  locale: Locale
): Promise<{ message: Message; empty: boolean } | null> {
  if (!looksLikeLocalFileAgentRequest(userText)) return null;
  const query = extractLocalSearchQuery(userText);
  if (!query) return null;
  const checkCancel = () => assertAgentNotCancelled(ctx.shouldCancel);

  let body = await executeAgentLocalTool(
    { tool: 'local_search', query, mode: 'filename', raw: '{}' },
    ctx,
    embed
  );

  checkCancel();
  if (localSearchResultLooksEmpty(body) && ctx.workspaceRoot && embed) {
    const semanticBody = await executeAgentLocalTool(
      { tool: 'local_search', query, mode: 'semantic', raw: '{}' },
      ctx,
      embed
    );
    if (!localSearchResultLooksEmpty(semanticBody)) body = semanticBody;
  }

  if (localSearchResultLooksEmpty(body)) {
    const keywords = query.split(/[\s,，、]+/).filter((k) => k.length >= 2);
    for (const kw of keywords) {
      if (kw === query) continue;
      checkCancel();
      const kwBody = await executeAgentLocalTool(
        { tool: 'local_search', query: kw, mode: 'filename', raw: '{}' },
        ctx,
        embed
      );
      if (!localSearchResultLooksEmpty(kwBody)) {
        body = kwBody;
        break;
      }
    }
  }

  if (localSearchResultLooksEmpty(body)) {
    const synonyms = expandTopicSynonyms(query).filter((s) => s !== query);
    for (const syn of synonyms) {
      checkCancel();
      const synBody = await executeAgentLocalTool(
        { tool: 'local_search', query: syn, mode: 'filename', raw: '{}' },
        ctx,
        embed
      );
      if (!localSearchResultLooksEmpty(synBody)) {
        body = `（按同义词「${syn}」匹配）\n${synBody}`;
        break;
      }
    }
  }

  let candidateDirs = '';
  if (localSearchResultLooksEmpty(body)) {
    const dirs = ['~/Documents', '~/Downloads', '~/Desktop'];
    const sections: string[] = [];
    for (const subpath of dirs) {
      checkCancel();
      const listText = await executeAgentLocalTool(
        { tool: 'local_list', subpath, maxDepth: 2, raw: '{}' },
        ctx,
        embed
      );
      if (
        !listText ||
        listText.startsWith('错误：') ||
        listText.startsWith('目录为空')
      ) {
        continue;
      }
      sections.push(`# ${subpath}\n${listText}`);
    }
    if (sections.length) candidateDirs = sections.join('\n\n').slice(0, 6000);
  }
  checkCancel();

  return {
    message: autoSearchSystemMessage(query, body, locale, candidateDirs),
    empty: localSearchResultLooksEmpty(body),
  };
}

export async function runAutoImageSearch(
  userText: string,
  ctx: AgentLocalToolContext,
  locale: Locale
): Promise<{ message: Message; files: FileInfo[]; empty: boolean } | null> {
  if (!looksLikeLocalImageFindRequest(userText)) return null;
  const query = extractLocalSearchQuery(userText);
  if (!query) return null;
  const limit = parseMaxImageAttachCount(userText) ?? 3;
  const files = await findLocalImagesByKeyword(query, ctx, limit);
  assertAgentNotCancelled(ctx.shouldCancel);
  const body =
    files.length > 0
      ? files.map((f) => `- ${f.name} (${f.path})`).join('\n')
      : '未找到匹配文件名的图片（.png/.jpg/.webp 等）。';
  const hint =
    files.length > 0
      ? locale === 'en'
        ? '\n\nImages above are already attached to the reply. Say ONE short sentence; do NOT generate images.'
        : '\n\n以上图片已自动贴到回复附件，请用一句话告知用户即可；禁止 AI 生图。'
      : locale === 'en'
        ? '\n\nNo local images found by filename. Tell the user briefly; do NOT generate images.'
        : '\n\n本机未找到匹配图片，请简要说明；禁止 AI 生图。';

  return {
    message: {
      id: `agent-auto-image-${Date.now()}`,
      role: 'system',
      content:
        locale === 'en'
          ? `[System ran local_search image]\nQuery: ${query}\n${body}${hint}`
          : `【系统已自动执行本机图片检索】\n关键词：${query}\n${body}${hint}`,
      timestamp: Date.now(),
      model: 'agent-auto-image',
    },
    files,
    empty: files.length === 0,
  };
}
