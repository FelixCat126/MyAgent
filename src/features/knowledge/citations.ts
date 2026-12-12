import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

export interface KnowledgeSource {
  ref: string;
  id: string;
  path: string;
  text: string;
  score?: number;
}

export interface KnowledgeCoverage {
  citedRefs: string[];
  invalidRefs: string[];
  uncovered: { start: number; end: number; text: string }[];
}

type MarkdownPoint = { offset?: number };
type MarkdownNode = {
  type: string;
  value?: string;
  url?: string;
  children?: MarkdownNode[];
  position?: { start: MarkdownPoint; end: MarkdownPoint };
};
type Range = { start: number; end: number };
type CitationMark = Range & { hasValidRef: boolean };

const parser = unified().use(remarkParse).use(remarkGfm);
const bodyBlocks = new Set(['heading', 'list', 'paragraph', 'table']);
const containerNodes = new Set(['delete', 'emphasis', 'list', 'listItem', 'paragraph', 'strong']);
const directoryLabels = new Set(['contents', 'directory', 'table of contents', '目录']);
const structuralLabels = new Set([
  'answer',
  'background',
  'conclusion',
  'contents',
  'example',
  'examples',
  'introduction',
  'notes',
  'overview',
  'references',
  'result',
  'results',
  'sources',
  'summary',
  'table of contents',
  'usage',
  '介绍',
  '信息',
  '内容',
  '分析',
  '目录',
  '参考来源',
  '参考资料',
  '参考文献',
  '背景',
  '说明',
  '结论',
  '结果',
  '总结',
  '概述',
  '来源',
  '注意',
  '注意事项',
  '示例',
  '例子',
  '用法',
  '答案',
  '简介',
  '建议',
  '步骤',
]);

function nodeRange(node: MarkdownNode): Range | null {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  return typeof start === 'number' && typeof end === 'number' && end >= start
    ? { start, end }
    : null;
}

/** Returns the first character after `](`, without being confused by nested labels. */
function markdownDestinationStart(raw: string): number | null {
  let depth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] === '\\') {
      i += 1;
      continue;
    }
    if (raw[i] === '[') depth += 1;
    if (raw[i] !== ']') continue;
    depth = Math.max(0, depth - 1);
    if (depth === 0 && raw[i + 1] === '(') return i + 2;
  }
  return null;
}

function collectIgnoredRanges(node: MarkdownNode, content: string, ranges: Range[]) {
  const range = nodeRange(node);
  if (['code', 'definition', 'html', 'image', 'imageReference', 'inlineCode'].includes(node.type)) {
    if (range) ranges.push(range);
    return;
  }
  if (node.type === 'link' && range) {
    const raw = content.slice(range.start, range.end);
    // Autolinks are URLs in their entirety. For normal links, retain the visible
    // label but hide the destination and optional title from citation scanning.
    if (!raw.startsWith('[')) {
      ranges.push(range);
      return;
    }
    const destinationStart = markdownDestinationStart(raw);
    if (destinationStart !== null) {
      ranges.push({ start: range.start + destinationStart, end: range.end });
    }
  }
  for (const child of node.children ?? []) collectIgnoredRanges(child, content, ranges);
}

function maskRanges(content: string, ranges: Range[]): string {
  // split('') deliberately uses UTF-16 code units so indices still match slice().
  const chars = content.split('');
  for (const { start, end } of ranges) {
    for (let i = Math.max(0, start); i < Math.min(content.length, end); i += 1) {
      if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
    }
  }
  return chars.join('');
}

function isEscaped(content: string, index: number): boolean {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && content[i] === '\\'; i -= 1) slashes += 1;
  return slashes % 2 === 1;
}

function parseCitationRefs(body: string): string[] | null {
  const refs = body.split(',').map((ref) => ref.trim());
  return refs.length > 0 && refs.every((ref) => /^K\d+$/.test(ref)) ? refs : null;
}

function markdownText(node: MarkdownNode, content: string): string {
  if (['blockquote', 'code', 'definition', 'html', 'image', 'imageReference', 'inlineCode', 'thematicBreak'].includes(node.type)) {
    return '';
  }
  if (node.type === 'text') return node.value ?? '';
  if (node.type === 'break') return ' ';
  if (node.type === 'link') {
    const range = nodeRange(node);
    if (range && !content.slice(range.start, range.end).startsWith('[')) return '';
  }
  const parts = (node.children ?? []).map((child) => markdownText(child, content));
  if (node.type === 'tableRow') return parts.join(' | ');
  if (['list', 'listItem', 'root', 'table'].includes(node.type)) return parts.join('\n');
  return parts.join('');
}

/** A list/paragraph made only of internal links is navigation, not a claim. */
function isAnchorDirectory(node: MarkdownNode, content: string): boolean {
  let anchorCount = 0;
  const visit = (current: MarkdownNode): boolean => {
    if (current.type === 'text') return !(current.value ?? '').trim();
    if (current.type === 'link') {
      if (!current.url?.trim().startsWith('#') || !markdownText(current, content).trim()) return false;
      anchorCount += 1;
      return true;
    }
    return containerNodes.has(current.type) && (current.children ?? []).every(visit);
  };
  return visit(node) && anchorCount > 0;
}

function normalizedLabel(text: string): string {
  return text
    .toLowerCase()
    .replace(/^(?:第[一二三四五六七八九十百千万\d]+[章节篇部]|[一二三四五六七八九十]+[、．.]|\d+(?:\.\d+)*[、．.)])\s*/, '')
    .replace(/[\s:：。]+$/g, '')
    .trim();
}

function isDirectoryIntro(node: MarkdownNode, content: string): boolean {
  if (node.type !== 'heading' && node.type !== 'paragraph') return false;
  const text = markdownText(node, content).replace(/\[[^\]\r\n]*\]/g, ' ');
  return directoryLabels.has(normalizedLabel(text));
}

function isCourtesyOrTransition(text: string): boolean {
  const value = text.trim().replace(/\s+/g, ' ').replace(/^[\s，,：:;；。！!？?~～]+|[\s，,：:;；。！!？?~～]+$/g, '');
  const withoutLeadIn = value.replace(/^(?:好的?|当然可以?|没问题|ok(?:ay)?|sure|certainly)[，,]\s*/i, '');
  const candidates = new Set([value, withoutLeadIn]);
  const patterns = [
    /^(?:你好|您好|嗨|哈喽|好的?|好呀|嗯|哦|是的|当然可以?|没问题|可以)$/u,
    /^(?:谢谢(?:你|您|大家)?|感谢(?:你|您|你的提问|您的提问)|不客气|不用谢|抱歉|对不起)$/u,
    /^希望.{0,24}(?:有帮助|帮到你|有所帮助)$/u,
    /^(?:如果(?:你|您)?还有问题|有问题)[，,]?(?:欢迎|可以)?(?:随时|继续)?(?:告诉我|提问|问我)$/u,
    /^以下(?:是|为)[\p{L}\p{N} ]{0,24}$/u,
    /^根据(?:上述|以上|这些)?(?:资料|文档|内容)[，,]?(?:整理|总结|归纳)?(?:如下)?$/u,
    /^(?:hi|hello|ok|okay|sure|certainly|of course|no problem|you'?re welcome|thanks|thank you|sorry)$/i,
    /^here(?:'s| is| are)(?: the| your| a| an)?[ \w-]{0,30}$/i,
    /^i hope (?:this|these|above).*(?:helps|helpful)$/i,
    /^let me know if you (?:have|need|want).*$/i,
  ];
  return [...candidates].some((candidate) => patterns.some((pattern) => pattern.test(candidate)));
}

function isFactualBodyBlock(node: MarkdownNode, content: string): boolean {
  // A header and delimiter without body rows only define an empty table.
  if (node.type === 'table' && (node.children ?? []).length < 2) return false;
  if (isAnchorDirectory(node, content)) return false;
  const text = markdownText(node, content)
    .replace(/\[[^\]\r\n]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(text)) return false;
  if (structuralLabels.has(normalizedLabel(text)) || isCourtesyOrTransition(text)) return false;
  return true;
}

/**
 * Analyze citation markers and block-level citation coverage in one answer.
 *
 * `start`/`end` are UTF-16 offsets into `content`, with an exclusive `end`.
 * Only refs supplied by this call's `sources` can be valid. This function does
 * not compare claims with source text, verify semantic support, or judge truth.
 */
export function analyzeKnowledgeAnswer(
  content: string,
  sources: readonly KnowledgeSource[],
  options: { partial?: boolean } = {},
): KnowledgeCoverage {
  const root = parser.parse(content) as unknown as MarkdownNode;
  const currentRefs = new Set(
    sources.map((source) => source.ref.trim()).filter((ref) => /^K\d+$/.test(ref)),
  );
  const ignoredRanges: Range[] = [];
  collectIgnoredRanges(root, content, ignoredRanges);
  for (const match of content.matchAll(/\b(?:https?:\/\/|ftp:\/\/|mailto:|www\.)[^\s<>]+/gi)) {
    if (typeof match.index === 'number') {
      ignoredRanges.push({ start: match.index, end: match.index + match[0].length });
    }
  }

  const visibleContent = maskRanges(content, ignoredRanges);
  const citedRefs = new Set<string>();
  const invalidRefs = new Set<string>();
  const marks: CitationMark[] = [];
  for (const match of visibleContent.matchAll(/\[([^\[\]\r\n]+)\]/g)) {
    const start = match.index;
    if (typeof start !== 'number' || isEscaped(content, start)) continue;
    const refs = parseCitationRefs(match[1]);
    if (!refs) continue;
    let hasValidRef = false;
    for (const ref of refs) {
      if (currentRefs.has(ref)) {
        citedRefs.add(ref);
        hasValidRef = true;
      } else {
        invalidRefs.add(ref);
      }
    }
    marks.push({ start, end: start + match[0].length, hasValidRef });
  }

  const uncovered: KnowledgeCoverage['uncovered'] = [];
  if (!options.partial) {
    let directoryListFollows = false;
    for (const node of root.children ?? []) {
      // A directory need not use anchor links: numbered plain-text entries are
      // navigation too when they immediately follow a Contents/目录 heading.
      if (directoryListFollows && node.type === 'list') {
        directoryListFollows = false;
        continue;
      }
      directoryListFollows = isDirectoryIntro(node, content);
      if (!bodyBlocks.has(node.type) || !isFactualBodyBlock(node, content)) continue;
      const range = nodeRange(node);
      if (!range || range.end <= range.start) continue;
      const hasCitation = marks.some(
        (mark) => mark.hasValidRef && mark.start >= range.start && mark.start < range.end,
      );
      if (!hasCitation) {
        uncovered.push({ ...range, text: content.slice(range.start, range.end) });
      }
    }
  }

  return { citedRefs: [...citedRefs], invalidRefs: [...invalidRefs], uncovered };
}
