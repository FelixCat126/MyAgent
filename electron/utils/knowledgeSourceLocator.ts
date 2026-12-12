import { extractTextFromPath } from './documentText';
import { resolveKnowledgeSourcePath } from './knowledgeSourceAccess';

export interface KnowledgeSourceLocation {
  page?: number;
  startOffset: number;
  endOffset: number;
  lineStart: number;
  lineEnd: number;
  excerpt: string;
  match: 'exact' | 'normalized';
}

function normalizedWithMap(text: string): { text: string; offsets: number[] } {
  let output = '';
  const offsets: number[] = [];
  let whitespace = false;
  for (let index = 0; index < text.length; index += 1) {
    if (/\s/.test(text[index])) {
      whitespace = true;
      continue;
    }
    if (whitespace && output) {
      output += ' ';
      offsets.push(index);
    }
    whitespace = false;
    output += text[index];
    offsets.push(index);
  }
  return { text: output, offsets };
}

function locateInText(text: string, snapshot: string): KnowledgeSourceLocation | null {
  const needle = snapshot.trim();
  if (!needle) return null;
  let start = text.indexOf(needle);
  let match: KnowledgeSourceLocation['match'] = 'exact';
  let end = start >= 0 ? start + needle.length : -1;
  if (start < 0) {
    const haystack = normalizedWithMap(text);
    const normalizedNeedle = normalizedWithMap(needle).text;
    const normalizedStart = haystack.text.indexOf(normalizedNeedle);
    if (normalizedStart < 0) return null;
    start = haystack.offsets[normalizedStart];
    const lastOffset = haystack.offsets[normalizedStart + normalizedNeedle.length - 1];
    end = lastOffset + 1;
    match = 'normalized';
  }
  const before = text.slice(0, start);
  const matched = text.slice(start, end);
  return {
    startOffset: start,
    endOffset: end,
    lineStart: before.split('\n').length,
    lineEnd: before.split('\n').length + matched.split('\n').length - 1,
    excerpt: matched.length > 6000 ? matched.slice(0, 6000) + '…' : matched,
    match,
  };
}

export async function locateKnowledgeSource(root: string, relativePath: string, snapshot: string): Promise<KnowledgeSourceLocation | null> {
  const resolved = await resolveKnowledgeSourcePath(root, relativePath);
  const document = await extractTextFromPath(resolved, relativePath);
  if (document.pages?.length) {
    for (const page of document.pages) {
      const found = locateInText(page.text, snapshot);
      if (found) return { ...found, page: page.page };
    }
  }
  return locateInText(document.text, snapshot);
}
