/**
 * Streaming Markdown helpers for flicker-free, low-overhead real-time rendering.
 *
 * - `splitMarkdownBlocks`: splits a document into semantically safe top-level blocks so
 *   finished blocks stay memoized while only the active tail block is re-parsed.
 * - `healStreamingMarkdown`: temporarily closes/hides incomplete trailing syntax
 *   (unclosed `**`, `~~`, `` ` ``, partial links/images, partial table separators,
 *   bare heading/fence markers) strictly while streaming so raw markers never flash.
 */

interface FenceState {
  char: '`' | '~';
  len: number;
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const BLANK_LINE_RE = /^[ \t]*$/;
const LIST_MARKER_RE = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;
const BLOCKQUOTE_RE = /^ {0,3}>/;
const INDENTED_CONT_RE = /^(?: {2,}|\t)\S/;
const REF_DEF_RE = /^ {0,3}\[(?!\s)[^\]]+\]:\s+\S/m;
const TABLE_SEP_PARTIAL_RE = /^ {0,3}\|?[ \t]*:?-{1,}:?(?:[ \t]*\|[ \t]*:?-{0,}:?)*[ \t]*\|?[ \t]*$/;
const TABLE_SEP_CELL_RE = /^:?-{1,}:?$/;
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;

function matchFenceOpen(line: string): FenceState | null {
  const m = FENCE_OPEN_RE.exec(line);
  if (!m) return null;
  const ticks = m[1];
  const info = m[2];
  const char = ticks[0] as '`' | '~';
  // Per CommonMark, backtick fence info strings cannot contain backticks.
  if (char === '`' && info.includes('`')) return null;
  return { char, len: ticks.length };
}

function isFenceClose(line: string, fence: FenceState): boolean {
  const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (!m) return false;
  return m[1][0] === fence.char && m[1].length >= fence.len;
}

function countPipeColumns(line: string): { count: number; hasOuterPipe: boolean } {
  const trimmed = line.trim();
  const hasOuterPipe = trimmed.startsWith('|') || trimmed.endsWith('|');
  const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const parts = inner.split('|');
  return { count: parts.length, hasOuterPipe };
}

/**
 * Splits normalized Markdown into independent top-level blocks that can be rendered
 * inside separate memoized `<ReactMarkdown>` instances without altering layout or semantics.
 */
export function splitMarkdownBlocks(markdown: string): string[] {
  if (!markdown) return [];
  // Keep documents with link/footnote reference definitions intact so cross-block refs resolve.
  if (REF_DEF_RE.test(markdown)) return [markdown];

  const lines = markdown.split('\n');
  const blocks: string[] = [];
  let start = 0;
  let fence: FenceState | null = null;
  let blockKind: 'none' | 'list' | 'blockquote' | 'other' = 'none';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (fence) {
      if (isFenceClose(line, fence)) fence = null;
      continue;
    }

    const opened = matchFenceOpen(line);
    if (opened) {
      fence = opened;
      if (blockKind === 'none') blockKind = 'other';
      continue;
    }

    if (BLANK_LINE_RE.test(line)) {
      let nextIdx = i + 1;
      while (nextIdx < lines.length && BLANK_LINE_RE.test(lines[nextIdx])) {
        nextIdx += 1;
      }
      if (nextIdx >= lines.length) {
        // Keep trailing blank lines attached to the current block.
        break;
      }
      const nextLine = lines[nextIdx];
      const keepTogether =
        blockKind === 'none' ||
        INDENTED_CONT_RE.test(nextLine) ||
        (blockKind === 'list' && LIST_MARKER_RE.test(nextLine)) ||
        (blockKind === 'blockquote' && BLOCKQUOTE_RE.test(nextLine));

      if (keepTogether) {
        i = nextIdx - 1;
        continue;
      }

      blocks.push(lines.slice(start, nextIdx).join('\n'));
      start = nextIdx;
      blockKind = 'none';
      i = nextIdx - 1;
      continue;
    }

    if (blockKind === 'none') {
      if (LIST_MARKER_RE.test(line)) blockKind = 'list';
      else if (BLOCKQUOTE_RE.test(line)) blockKind = 'blockquote';
      else blockKind = 'other';
    } else if (blockKind === 'other' && LIST_MARKER_RE.test(line)) {
      blockKind = 'list';
    }
  }

  const tail = lines.slice(start).join('\n');
  if (tail.length > 0 || blocks.length === 0) blocks.push(tail);
  return blocks;
}

/**
 * Splits text into `[prefix, tail]` where `prefix` ends right after the last closed
 * fenced code block (if any), and `tail` is the trailing segment outside open fences.
 * Returns `{ inOpenFence: true }` if the text ends inside an unclosed fenced code block.
 */
function locateTrailingSegment(text: string): {
  prefix: string;
  tail: string;
  openFence: FenceState | null;
} {
  const lines = text.split('\n');
  let fence: FenceState | null = null;
  let lastClosedEndLine = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (isFenceClose(line, fence)) {
        fence = null;
        lastClosedEndLine = i;
      }
      continue;
    }
    const opened = matchFenceOpen(line);
    if (opened) fence = opened;
  }

  if (fence) {
    return { prefix: '', tail: text, openFence: fence };
  }
  if (lastClosedEndLine < 0) {
    return { prefix: '', tail: text, openFence: null };
  }
  if (lastClosedEndLine >= lines.length - 1) {
    return { prefix: text, tail: '', openFence: null };
  }
  return {
    prefix: lines.slice(0, lastClosedEndLine + 1).join('\n') + '\n',
    tail: lines.slice(lastClosedEndLine + 1).join('\n'),
    openFence: null,
  };
}

function tryHealPartialTableSeparator(tail: string): string | null {
  if (tail.endsWith('\n')) return null;
  const nlIdx = tail.lastIndexOf('\n');
  if (nlIdx < 0) return null;
  const lastLine = tail.slice(nlIdx + 1);
  if (!TABLE_SEP_PARTIAL_RE.test(lastLine)) return null;

  const beforeLast = tail.slice(0, nlIdx);
  const prevNlIdx = beforeLast.lastIndexOf('\n');
  const prevLine = prevNlIdx >= 0 ? beforeLast.slice(prevNlIdx + 1) : beforeLast;
  if (!prevLine.includes('|') || TABLE_SEP_PARTIAL_RE.test(prevLine)) return null;

  const headerInfo = countPipeColumns(prevLine);
  if (headerInfo.count < 2 && !headerInfo.hasOuterPipe) return null;

  const rawCells = lastLine
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

  const lastTrimmed = lastLine.trim();
  const hasClosingPipe = !headerInfo.hasOuterPipe || lastTrimmed.endsWith('|');
  const allComplete =
    hasClosingPipe &&
    rawCells.length === headerInfo.count &&
    rawCells.every((c) => TABLE_SEP_CELL_RE.test(c));
  if (allComplete) return null;

  // Avoid turning a standalone thematic break like `---` after prose containing `|` into a table.
  if (!lastTrimmed.startsWith('|') && headerInfo.count < 2) return null;
  if (!lastLine.includes('|') && !headerInfo.hasOuterPipe) return null;

  const paddedCells: string[] = [];
  for (let i = 0; i < headerInfo.count; i++) {
    const raw = rawCells[i] ?? '';
    if (/^:?-{3,}:?$/.test(raw)) paddedCells.push(raw);
    else if (raw.startsWith(':')) paddedCells.push(':---');
    else paddedCells.push('---');
  }
  const completedSep = `| ${paddedCells.join(' | ')} |`;
  return `${beforeLast}\n${completedSep}`;
}

interface EmphasisOpener {
  marker: string;
  /** Index in `text` where the opener starts. */
  start: number;
  /** Index in `text` immediately after the opener. */
  end: number;
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && WORD_CHAR_RE.test(ch);
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch);
}

function healInlineTokens(tail: string): string {
  // Handle incomplete trailing image (`![...` without closing `)`) or link (`[label](...` without closing `)`)
  // on the final line only, while scanning outside inline code spans.
  const len = tail.length;
  let i = 0;
  let openCodeLen = 0;
  let openCodeStart = -1;
  let pendingImageStart = -1;
  let pendingLink: { bracketStart: number; labelEnd: number; parenStart: number } | null = null;
  const stack: EmphasisOpener[] = [];

  const canPopMatch = (marker: string): boolean => {
    for (let s = stack.length - 1; s >= 0; s--) {
      if (stack[s].marker === marker) return true;
    }
    return false;
  };

  while (i < len) {
    const ch = tail[i];

    // Escaped character outside inline code.
    if (openCodeLen === 0 && ch === '\\' && i + 1 < len) {
      i += 2;
      continue;
    }

    // Backtick run (inline code span).
    if (ch === '`') {
      let runEnd = i;
      while (runEnd < len && tail[runEnd] === '`') runEnd += 1;
      const runLen = runEnd - i;
      if (openCodeLen === 0) {
        openCodeLen = runLen;
        openCodeStart = i;
      } else if (runLen === openCodeLen) {
        openCodeLen = 0;
        openCodeStart = -1;
      }
      i = runEnd;
      continue;
    }

    if (openCodeLen > 0) {
      i += 1;
      continue;
    }

    // Blank line terminates paragraph-level inline emphasis / links in CommonMark.
    if (ch === '\n') {
      let j = i + 1;
      while (j < len && (tail[j] === ' ' || tail[j] === '\t')) j += 1;
      if (j < len && tail[j] === '\n') {
        stack.length = 0;
      }
      pendingImageStart = -1;
      pendingLink = null;
      i += 1;
      continue;
    }

    // Image start: `![`
    if (ch === '!' && tail[i + 1] === '[') {
      pendingImageStart = i;
      pendingLink = null;
      i += 2;
      continue;
    }

    if (pendingImageStart >= 0 && ch === ')') {
      pendingImageStart = -1;
      i += 1;
      continue;
    }

    // Link `[label](dest)` detection on current line.
    if (ch === '[' && pendingImageStart < 0 && pendingLink === null) {
      const closeBracket = tail.indexOf(']', i + 1);
      const nextNl = tail.indexOf('\n', i + 1);
      if (closeBracket > i && (nextNl < 0 || closeBracket < nextNl)) {
        if (tail[closeBracket + 1] === '(') {
          const closeParen = tail.indexOf(')', closeBracket + 2);
          if (closeParen < 0 || (nextNl >= 0 && closeParen > nextNl)) {
            pendingLink = {
              bracketStart: i,
              labelEnd: closeBracket,
              parenStart: closeBracket + 1,
            };
          }
        }
      }
    }

    if (pendingLink && i > pendingLink.parenStart && ch === ')') {
      pendingLink = null;
    }

    // Skip emphasis scanning inside an incomplete link/image destination that we'll strip/unwrap.
    if (pendingImageStart >= 0 || (pendingLink && i >= pendingLink.parenStart)) {
      i += 1;
      continue;
    }

    // Strikethrough `~~`
    if (ch === '~' && tail[i + 1] === '~') {
      if (canPopMatch('~~')) {
        while (stack.length && stack.pop()!.marker !== '~~') {
          /* unwind inner unclosed markers */
        }
      } else {
        stack.push({ marker: '~~', start: i, end: i + 2 });
      }
      i += 2;
      continue;
    }

    // Asterisk / underscore emphasis runs.
    if (ch === '*' || ch === '_') {
      const isLineStart = i === 0 || tail[i - 1] === '\n';
      let runEnd = i;
      while (runEnd < len && tail[runEnd] === ch) runEnd += 1;
      const runLen = runEnd - i;
      const prevCh = i > 0 ? tail[i - 1] : undefined;
      const nextCh = runEnd < len ? tail[runEnd] : undefined;

      // Ignore bullet list markers (`* item`) and thematic breaks (`* * *` / `___`).
      if (isLineStart && runLen === 1 && ch === '*' && isWhitespace(nextCh)) {
        i = runEnd;
        continue;
      }
      if (runLen >= 3 && (isLineStart || prevCh === ' ') && isWhitespace(nextCh)) {
        i = runEnd;
        continue;
      }

      const leftFlank = !isWhitespace(nextCh) && (ch === '*' || !isWordChar(prevCh));
      const rightFlank = !isWhitespace(prevCh) && (ch === '*' || !isWordChar(nextCh));

      // Consume run in chunks of 3/2/1 matching existing openers first.
      let remaining = runLen;
      let cursor = i;
      while (remaining > 0) {
        if (rightFlank) {
          if (remaining >= 2 && stack.at(-1)?.marker === ch + ch) {
            stack.pop();
            cursor += 2;
            remaining -= 2;
            continue;
          }
          if (remaining >= 1 && stack.at(-1)?.marker === ch) {
            stack.pop();
            cursor += 1;
            remaining -= 1;
            continue;
          }
          if (remaining >= 2 && canPopMatch(ch + ch)) {
            while (stack.length && stack.pop()!.marker !== ch + ch) {
              /* unwind inner */
            }
            cursor += 2;
            remaining -= 2;
            continue;
          }
          if (remaining >= 1 && canPopMatch(ch)) {
            while (stack.length && stack.pop()!.marker !== ch) {
              /* unwind inner */
            }
            cursor += 1;
            remaining -= 1;
            continue;
          }
        }
        if (leftFlank || remaining === runLen && !rightFlank && nextCh === undefined) {
          // A bare opener at the very end of the buffer (e.g. `这是 **`) is handled below.
          const step = remaining >= 3 ? 2 : remaining;
          const marker = ch.repeat(step);
          stack.push({ marker, start: cursor, end: cursor + step });
          cursor += step;
          remaining -= step;
          continue;
        }
        cursor += 1;
        remaining -= 1;
      }
      i = runEnd;
      continue;
    }

    i += 1;
  }

  // 1. Close or drop unclosed inline code span first (never mutate code contents).
  if (openCodeLen > 0) {
    const inner = tail.slice(openCodeStart + openCodeLen);
    if (!inner.trim()) return tail.slice(0, openCodeStart);
    return tail + '`'.repeat(openCodeLen);
  }

  // 2. Hide incomplete trailing image `![...` (prevents raw URLs or broken icons mid-stream).
  if (pendingImageStart >= 0) {
    return healInlineTokens(tail.slice(0, pendingImageStart));
  }

  // 3. Unwrap incomplete trailing link `[label](url...` -> `label`.
  if (pendingLink) {
    const label = tail.slice(pendingLink.bracketStart + 1, pendingLink.labelEnd);
    return healInlineTokens(tail.slice(0, pendingLink.bracketStart) + label);
  }

  // 4. Close unclosed emphasis/strikethrough openers (dropping empty dangling trailing openers).
  if (!stack.length) return tail;

  let working = tail;
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    const afterOpener = working.slice(top.end);
    if (!afterOpener.trim()) {
      working = working.slice(0, top.start);
      stack.pop();
    } else {
      break;
    }
  }
  if (!stack.length) return working;

  const closingMarkers = stack
    .slice()
    .reverse()
    .map((item) => item.marker)
    .join('');

  // Keep trailing whitespace outside the closing delimiter so CommonMark right-flanking holds
  // (e.g. `**hello ` -> `**hello** `, preventing flicker to literal `**hello **` on every space).
  const trailingWsMatch = /([ \t]+)$/.exec(working);
  if (trailingWsMatch) {
    const body = working.slice(0, -trailingWsMatch[1].length);
    return `${body}${closingMarkers}${trailingWsMatch[1]}`;
  }
  return `${working}${closingMarkers}`;
}

/**
 * Heals incomplete trailing Markdown syntax strictly during live streaming so formatting
 * stays clean in real time and transitions seamlessly into the final render.
 */
export function healStreamingMarkdown(raw: string): string {
  if (!raw) return raw;

  const { prefix, tail, openFence } = locateTrailingSegment(raw);

  if (openFence) {
    // Strip 1–2 trailing partial closing fence characters on their own last line (e.g. `` ` `` / `` `` ``).
    const nlIdx = tail.lastIndexOf('\n');
    if (nlIdx >= 0) {
      const lastLine = tail.slice(nlIdx + 1);
      const partialCloseRe = new RegExp(`^ {0,3}${openFence.char}{1,2}[ \\t]*$`);
      if (partialCloseRe.test(lastLine)) {
        return tail.slice(0, nlIdx);
      }
    }
    return tail;
  }

  let workingTail = tail;

  // Strip a bare trailing 1–2 tick/tilde line before a fence opener finishes streaming.
  if (!workingTail.endsWith('\n')) {
    const nlIdx = workingTail.lastIndexOf('\n');
    const lastLine = nlIdx >= 0 ? workingTail.slice(nlIdx + 1) : workingTail;
    if (/^ {0,3}(?:`{1,2}|~{1,2})[ \t]*$/.test(lastLine)) {
      workingTail = nlIdx >= 0 ? workingTail.slice(0, nlIdx) : '';
    } else if (/^ {0,3}#{1,6}$/.test(lastLine)) {
      // Avoid briefly flashing bare `#` / `##` / `###` before the heading space arrives.
      workingTail = nlIdx >= 0 ? workingTail.slice(0, nlIdx) : '';
    }
  }

  const healedTable = tryHealPartialTableSeparator(workingTail);
  if (healedTable !== null) {
    return `${prefix}${healedTable}`;
  }

  return `${prefix}${healInlineTokens(workingTail)}`;
}
