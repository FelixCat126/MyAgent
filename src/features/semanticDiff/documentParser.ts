import {
  normalizeText, normalizeExcerpt, createAnchor, chineseInteger,
  canonicalDecimal, multiplyDecimal, parseHeading,
} from "./normalize";
import type {
  DocumentSide,
  IssueSeverity,
  ProcessingWarning,
  SemanticDocument,
  SourceAnchor,
  StructuredCellInput,
  StructuredTable,
  ConsistencyIssueCode,
  DocumentWarning,
  FileEntry,
} from './types';

export interface AnchoredLine {
  text: string;
  anchor: SourceAnchor;
  segmentIndex: number;
}

export interface SubjectMention {
  role: string;
  name: string;
  canonical: string;
  anchor: SourceAnchor;
}

export interface DateMention {
  kind: string;
  value: string;
  normalized: string;
  valid: boolean;
  anchor: SourceAnchor;
}

export interface AmountMention {
  kind: string;
  value: string;
  normalized: string;
  currency: string;
  anchor: SourceAnchor;
}

export interface DeadlineMention {
  kind: string;
  value: string;
  normalized: string;
  anchor: SourceAnchor;
}

export type ObligationMode = 'must' | 'prohibit' | 'may';

export interface ResponsibilityMention {
  actor: string;
  action: string;
  mode: ObligationMode;
  value: string;
  normalized: string;
  anchor: SourceAnchor;
  hasTemporal: boolean;
}

export interface InternalClause {
  index: number;
  number?: string;
  title?: string;
  lines: AnchoredLine[];
  text: string;
  normalizedText: string;
  anchor: SourceAnchor;
  subjects: SubjectMention[];
  dates: DateMention[];
  amounts: AmountMention[];
  deadlines: DeadlineMention[];
  responsibilities: ResponsibilityMention[];
}

export interface ParsedCell {
  value: string;
  address: string;
  row: number;
  column: number;
  anchor: SourceAnchor;
}

export interface ParsedTable {
  index: number;
  key: string;
  sheet: string;
  anchor: SourceAnchor;
  rows: ParsedCell[][];
}

export interface NamedFile {
  name: string;
  normalized: string;
  anchor: SourceAnchor;
}

export interface WarningDraft {
  kind: ProcessingWarning['kind'];
  message: string;
  anchor?: SourceAnchor;
}

export interface ParsedDocument {
  side: DocumentSide;
  input: SemanticDocument;
  clauses: InternalClause[];
  tables: ParsedTable[];
  attachments?: NamedFile[];
  references: NamedFile[];
  warnings: WarningDraft[];
  invalidDates: DateMention[];
}

export interface IssueDraft {
  code: ConsistencyIssueCode;
  severity: IssueSeverity;
  message: string;
  anchor: SourceAnchor;
  relatedAnchors?: SourceAnchor[];
}

export interface ClausePair {
  leftIndex?: number;
  rightIndex?: number;
}

export interface Pair<T> {
  left?: T;
  right?: T;
}

export const DISCLAIMER =
  '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。' as const;

export const ROLE_SOURCE =
  '甲方|乙方|丙方|丁方|戊方|发包人|承包人|买受人|出卖人|买方|卖方|采购人|采购方|供应商|服务商|承包商|出租人|承租人|出租方|承租方|委托方|受托方|债权人|债务人|借款人|贷款人|担保人|抵押人|抵押权人';
export const ROLE_PATTERN = new RegExp(`^(?:${ROLE_SOURCE})$`);
export const DATE_SOURCE =
  '(?:\\d{4}\\s*年\\s*\\d{1,2}\\s*月\\s*\\d{1,2}\\s*日|\\d{4}\\s*年\\s*\\d{1,2}\\s*月|\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2})';
export const DATE_PATTERN = new RegExp(DATE_SOURCE, 'g');
export const CHINESE_DIGIT_SOURCE = '零〇一二三四五六七八九十百千万亿两壹贰叁肆伍陆柒捌玖拾佰仟萬億';
export const NUMBER_SOURCE = `(?:\\d[\\d,]*(?:\\.\\d+)?|[${CHINESE_DIGIT_SOURCE}]+)`;
export const AMOUNT_PATTERN = new RegExp(
  `(?:(?:人民币|美元|港币|欧元|日元|英镑|RMB|CNY|USD|HKD|EUR|GBP|JPY|US\\$|HK\\$)\\s*)?[¥￥$€£]?\\s*[+-]?${NUMBER_SOURCE}(?:\\s*(?:万元|亿元|万美元|亿港元|万欧元|万|亿|元|块|美元|港币|欧元|日元|英镑))?(?:\\s*整)?`,
  'gi',
);
export const DURATION_PATTERN = new RegExp(
  `([${CHINESE_DIGIT_SOURCE}]+|\\d+(?:\\.\\d+)?)\\s*(个)?(工作日|自然日|日历日|个月|天|日|月|年)`,
  'g',
);
export const ACTION_PATTERN =
  /支付|付款|交付|交货|提供|完成|维修|赔偿|保密|通知|验收|开具|办理|退还|履行|提交|保证|修缮|运输|安装|培训|协助|开票|结算|回购|投保|报批|备案|解除|终止|清理|返还|移交|保管|检验|检测|审查|整改|承担/;

export function buildLines(side: DocumentSide, document: SemanticDocument): AnchoredLine[] {
  const lines: AnchoredLine[] = [];
  let nextImplicitLine = 1;
  document.segments.forEach((segment, segmentIndex) => {
    const parts = segment.text.replace(/\r\n?/g, '\n').split('\n');
    const firstLine = segment.line ?? nextImplicitLine;
    parts.forEach((text, index) => {
      const line = firstLine + index;
      lines.push({
        text,
        segmentIndex,
        anchor: createAnchor(side, document.path, {
          path: segment.path,
          line,
          page: segment.page,
          excerpt: text,
          segmentId: segment.id,
        }),
      });
    });
    nextImplicitLine = firstLine + parts.length;
  });
  return lines;
}

export function clauseFromLines(
  index: number,
  lines: AnchoredLine[],
  heading?: { number?: string; title?: string },
): InternalClause | undefined {
  const meaningful = lines.filter((line) => line.text.trim().length > 0);
  const first = meaningful[0];
  if (!first) return undefined;
  const text = meaningful.map((line) => line.text.trim()).join('\n');
  return {
    index,
    ...(heading?.number ? { number: heading.number } : {}),
    ...(heading?.title ? { title: heading.title } : {}),
    lines: meaningful,
    text,
    normalizedText: normalizeText(text),
    anchor: first.anchor,
    subjects: [],
    dates: [],
    amounts: [],
    deadlines: [],
    responsibilities: [],
  };
}

export function splitClauses(lines: AnchoredLine[]): InternalClause[] {
  const clauses: InternalClause[] = [];
  let currentLines: AnchoredLine[] = [];
  let currentHeading: { number?: string; title?: string } | undefined;
  const flush = (): void => {
    const clause = clauseFromLines(clauses.length, currentLines, currentHeading);
    if (clause) clauses.push(clause);
    currentLines = [];
    currentHeading = undefined;
  };
  for (const line of lines) {
    const trimmed = line.text.trim();
    const heading = trimmed ? parseHeading(trimmed) : undefined;
    if (heading) {
      flush();
      currentHeading = heading;
      currentLines = [line];
      continue;
    }
    if (!trimmed) continue;
    const previous = currentLines[currentLines.length - 1];
    if (
      previous &&
      !currentHeading?.number &&
      !currentHeading?.title &&
      previous.segmentIndex !== line.segmentIndex
    ) {
      flush();
    }
    currentLines.push(line);
  }
  flush();
  return clauses;
}

export function semanticKind(text: string): string {
  if (/付款|支付|价款|费用|结算|收款|应收|应付/.test(text)) return 'payment';
  if (/交付|交货|验收|移交/.test(text)) return 'delivery';
  if (/签订|签署/.test(text)) return 'signing';
  if (/生效/.test(text)) return 'effective';
  if (/违约|赔偿|违约金/.test(text)) return 'penalty';
  if (/保证金|押金|担保/.test(text)) return 'deposit';
  if (/保密/.test(text)) return 'confidentiality';
  if (/维修|保修|质保/.test(text)) return 'warranty';
  if (/通知|送达/.test(text)) return 'notice';
  if (/服务|履行|完成|工期/.test(text)) return 'performance';
  if (/合计|总计|总额|共计|金额|单价|总价|报价|预算/.test(text)) return 'amount';
  return 'general';
}

export function dateKind(text: string, start: number, end: number): string {
  const before = text.slice(Math.max(0, start - 18), start);
  const after = text.slice(end, Math.min(text.length, end + 18));
  const context = `${before}|${after}`;
  if (/签[订署][^|]{0,10}$/.test(before)) return 'signing';
  if (/生效[^|]{0,10}$/.test(before) || /^起?生效/.test(after)) return 'effective';
  if (/交付|交货|验收|移交/.test(context)) return 'delivery';
  if (/付款|支付|结算/.test(context)) return 'payment';
  if (/开始|开工|起始|自[^|]{0,3}$/.test(before) || /^起/.test(after)) return 'start';
  if (/结束|终止|到期|竣工|届满|^至|^到/.test(after) || /至$|到$/.test(before)) {
    return 'end';
  }
  return 'date';
}

export function normalizeDate(raw: string): { normalized: string; valid: boolean } {
  const compact = raw.replace(/\s/g, '');
  let year = 0;
  let month = 0;
  let day: number | undefined;
  let match = /^(\d{4})年(\d{1,2})月(?:(\d{1,2})日)?$/.exec(compact);
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = match[3] === undefined ? undefined : Number(match[3]);
  } else {
    match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(compact);
    if (match) {
      year = Number(match[1]);
      month = Number(match[2]);
      day = Number(match[3]);
    }
  }
  if (year === 0 || month < 1 || month > 12) {
    return { normalized: normalizeText(raw), valid: false };
  }
  if (day === undefined) {
    return {
      normalized: `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}`,
      valid: true,
    };
  }
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const maximum = days[month - 1] ?? 0;
  const valid = day >= 1 && day <= maximum;
  return {
    normalized: `${year.toString().padStart(4, '0')}-${month.toString().padStart(2, '0')}-${day
      .toString()
      .padStart(2, '0')}`,
    valid,
  };
}

export function currencyOf(raw: string, context: string): string {
  const value = raw.toUpperCase();
  if (/HK\$|HKD|港币/.test(value)) return 'HKD';
  if (/US\$|USD|美元|\$/.test(value)) return 'USD';
  if (/EUR|欧元|€/.test(value)) return 'EUR';
  if (/GBP|英镑|£/.test(value)) return 'GBP';
  if (/JPY|日元/.test(value)) return 'JPY';
  if (/人民币|RMB|CNY|[¥￥]|元|块/.test(value)) return 'CNY';
  if (/人民币|RMB|CNY|单位\s*[：:]?\s*元|[（(]\s*元\s*[）)]/.test(context.toUpperCase())) {
    return 'CNY';
  }
  return '';
}

export function amountFromMatch(raw: string, context: string): { normalized: string; currency: string } | undefined {
  const numberMatch = new RegExp(`[+-]?${NUMBER_SOURCE}`).exec(raw);
  if (!numberMatch) return undefined;
  const numberText = numberMatch[0];
  const suffix = raw.slice((numberMatch.index ?? 0) + numberText.length);
  let normalized: string | undefined;
  if (/^[+-]?\d/.test(numberText)) {
    normalized = canonicalDecimal(numberText);
  } else {
    const integer = chineseInteger(numberText);
    normalized = integer === undefined ? undefined : canonicalDecimal(integer);
  }
  if (normalized === undefined) return undefined;
  if (/^\s*(?:万元|万美元|万)/.test(suffix)) normalized = multiplyDecimal(normalized, 4);
  if (/^\s*(?:亿元|亿港元|亿欧元|亿)/.test(suffix)) normalized = multiplyDecimal(normalized, 8);
  return { normalized, currency: currencyOf(raw, context) };
}

export function extractAmounts(text: string, anchor: SourceAnchor, context = text): AmountMention[] {
  const amounts: AmountMention[] = [];
  const moneyContext =
    /金额|价款|费用|付费|付款|支付|合计|总计|总额|共计|单价|总价|违约金|保证金|押金|赔偿|结算|预算|报价|税|收款|应收|应付|人民币|币/.test(
      context,
    );
  AMOUNT_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = AMOUNT_PATTERN.exec(text)) !== null) {
    const raw = match[0].trim();
    const start = match.index + match[0].indexOf(raw.charAt(0));
    const end = start + raw.length;
    const previous = text.slice(Math.max(0, start - 1), start);
    const next = text.slice(end, end + 1);
    const explicit = /人民币|美元|港币|欧元|日元|英镑|RMB|CNY|USD|HKD|EUR|GBP|JPY|US\$|HK\$|[¥￥$€£]|元|块/i.test(
      raw,
    );
    const scaledMoney = /万|亿/.test(raw) && moneyContext;
    if ((!explicit && !moneyContext) || (!explicit && !scaledMoney && !/\d/.test(raw))) {
      if (raw.length === 0) AMOUNT_PATTERN.lastIndex += 1;
      continue;
    }
    if (/[年月日号%％]/.test(next) || /[年月日第]/.test(previous)) continue;
    if (
      !text.slice(0, start).trim() &&
      (/^[.．、]$/.test(next) || /^\d+(?:\.\d+)+\s+/.test(text.slice(start)))
    ) {
      continue;
    }
    if (/^[+-]?\d/.test(raw) === false && /[年月日]/.test(next)) continue;
    const parsed = amountFromMatch(raw, context);
    if (!parsed) continue;
    amounts.push({
      kind: semanticKind(text.slice(Math.max(0, start - 20), Math.min(text.length, end + 12))),
      value: raw,
      normalized: parsed.normalized,
      currency: parsed.currency,
      anchor: { ...anchor, excerpt: normalizeExcerpt(text) },
    });
  }
  return amounts;
}

export function cleanSubjectName(value: string): string {
  return value
    .split(/[（(]?\s*以下简称/)[0]
    .trim()
    .replace(/[（(].*$/, '')
    .replace(/[，。；;].*$/, '')
    .trim();
}

export function canonicalSubject(value: string): string {
  return normalizeText(value)
    .replace(/(?:有限责任公司|股份有限公司|有限公司|集团公司|公司)$/g, '')
    .replace(/[《》「」『』]/g, '');
}

export function sameSubject(left: SubjectMention, right: SubjectMention): boolean {
  if (left.canonical === right.canonical) return true;
  const shorter = left.canonical.length <= right.canonical.length ? left.canonical : right.canonical;
  const longer = left.canonical.length <= right.canonical.length ? right.canonical : left.canonical;
  return shorter.length >= 2 && longer.endsWith(shorter);
}

export function extractSubjects(text: string, anchor: SourceAnchor): SubjectMention[] {
  const subjects: SubjectMention[] = [];
  const declaration = new RegExp(
    `(${ROLE_SOURCE})\\s*(?:[（(][^）)\\n]{0,30}[）)])?\\s*[：:]\\s*([^\\n，。；;]+)`,
    'g',
  );
  let match: RegExpExecArray | null;
  while ((match = declaration.exec(text)) !== null) {
    const role = match[1] ?? '';
    const name = cleanSubjectName(match[2] ?? '');
    if (name) {
      subjects.push({ role, name, canonical: canonicalSubject(name), anchor });
    }
  }
  const apposition = new RegExp(`(${ROLE_SOURCE})\\s*[（(]([^）)\\n]{1,50})[）)]`, 'g');
  while ((match = apposition.exec(text)) !== null) {
    const role = match[1] ?? '';
    const rawName = (match[2] ?? '').trim();
    if (/以下简称|又称|即/.test(rawName) || ROLE_PATTERN.test(rawName)) continue;
    const name = cleanSubjectName(rawName);
    if (name && canonicalSubject(name)) {
      subjects.push({ role, name, canonical: canonicalSubject(name), anchor });
    }
  }
  return subjects;
}

export function extractDates(
  text: string,
  anchor: SourceAnchor,
  warnings: WarningDraft[],
  invalidDates: DateMention[],
): DateMention[] {
  const dates: DateMention[] = [];
  DATE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DATE_PATTERN.exec(text)) !== null) {
    const value = match[0].replace(/\s/g, '');
    const parsed = normalizeDate(value);
    const mention: DateMention = {
      kind: dateKind(text, match.index, match.index + match[0].length),
      value,
      normalized: parsed.normalized,
      valid: parsed.valid,
      anchor: { ...anchor, excerpt: normalizeExcerpt(text) },
    };
    dates.push(mention);
    if (!parsed.valid) {
      invalidDates.push(mention);
      warnings.push({ kind: 'parsing', message: `无法确认有效日期：${value}`, anchor: mention.anchor });
    }
  }
  return dates;
}

export function durationUnit(value: string): string {
  if (value === '工作日') return 'workday';
  if (value === '自然日' || value === '日历日') return 'calendar-day';
  if (value === '日' || value === '天') return 'day';
  if (value === '月' || value === '个月') return 'month';
  return 'year';
}

export function extractDeadlines(text: string, anchor: SourceAnchor): DeadlineMention[] {
  const deadlines: DeadlineMention[] = [];
  DURATION_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DURATION_PATTERN.exec(text)) !== null) {
    const previous = text.slice(Math.max(0, match.index - 1), match.index);
    const unit = match[3] ?? '';
    const following = text.slice(match.index + match[0].length);
    if (/[年月0-9]/.test(previous) && /月|日/.test(unit)) continue;
    if (unit === '年' && /^\s*\d{1,2}\s*月/.test(following)) continue;
    const numberText = match[1] ?? '';
    const canonical = /^\d/.test(numberText)
      ? canonicalDecimal(numberText)
      : chineseInteger(numberText);
    if (canonical === undefined) continue;
    const canonicalUnit = durationUnit(unit);
    deadlines.push({
      kind: semanticKind(text),
      value: match[0],
      normalized: `${canonical}|${canonicalUnit}`,
      anchor: { ...anchor, excerpt: normalizeExcerpt(text) },
    });
  }
  return deadlines;
}

export function obligationMode(text: string): ObligationMode | undefined {
  if (/不得|不应|严禁|禁止/.test(text)) return 'prohibit';
  if (/应当|必须|须|负责|承担|应|需/.test(text)) return 'must';
  if (/有权|可以|可/.test(text)) return 'may';
  return undefined;
}

export function stripDetailsForResponsibility(text: string): string {
  const withoutDates = text.replace(new RegExp(DATE_SOURCE, 'g'), '');
  const withoutAmounts = withoutDates.replace(AMOUNT_PATTERN, '');
  return withoutAmounts.replace(DURATION_PATTERN, '');
}

export function sentencesOf(text: string): string[] {
  return (text.match(/[^。；;！？!?]+[。；;！？!?]?/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

export function extractResponsibilities(text: string, anchor: SourceAnchor): ResponsibilityMention[] {
  const responsibilities: ResponsibilityMention[] = [];
  const roleAtStart = new RegExp(`^(?:${ROLE_SOURCE})`);
  for (const sentence of sentencesOf(text)) {
    const mode = obligationMode(sentence);
    const action = ACTION_PATTERN.exec(sentence)?.[0];
    ACTION_PATTERN.lastIndex = 0;
    if (!mode || !action) continue;
    const actor = roleAtStart.exec(sentence.slice(0, 24))?.[0] ?? '';
    responsibilities.push({
      actor,
      action,
      mode,
      value: sentence,
      normalized: `${actor}|${mode}|${action}|${normalizeText(stripDetailsForResponsibility(sentence))}`,
      anchor: { ...anchor, excerpt: normalizeExcerpt(sentence) },
      hasTemporal:
        new RegExp(DATE_SOURCE).test(sentence) ||
        DURATION_PATTERN.test(sentence) ||
        /期限|截止|届满|到期|以前|之前|以内|内支付|内完成|内交付/.test(sentence),
    });
    DURATION_PATTERN.lastIndex = 0;
  }
  return responsibilities;
}

export function enrichClauses(clauses: InternalClause[], warnings: WarningDraft[], invalidDates: DateMention[]): void {
  for (const clause of clauses) {
    for (const line of clause.lines) {
      clause.subjects.push(...extractSubjects(line.text, line.anchor));
      clause.dates.push(...extractDates(line.text, line.anchor, warnings, invalidDates));
      clause.amounts.push(...extractAmounts(line.text, line.anchor));
      clause.deadlines.push(...extractDeadlines(line.text, line.anchor));
      clause.responsibilities.push(...extractResponsibilities(line.text, line.anchor));
    }
  }
}

export function columnName(index: number): string {
  let value = index + 1;
  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

export function parseTable(
  side: DocumentSide,
  document: SemanticDocument,
  table: StructuredTable,
  index: number,
  warnings: WarningDraft[],
): ParsedTable {
  const sheet = table.sheet ?? table.id ?? `表${index + 1}`;
  const tableLine = table.line ?? 1;
  const tableAnchor = createAnchor(side, document.path, {
    path: table.path,
    line: tableLine,
    page: table.page,
    sheet,
    excerpt: sheet,
  });
  const rows: ParsedCell[][] = [];
  const addresses = new Set<string>();
  table.rows.forEach((row, rowIndex) => {
    const parsedRow: ParsedCell[] = [];
    row.forEach((cell: StructuredCellInput, columnIndex) => {
      const structured = typeof cell === 'string' ? undefined : cell;
      const value = typeof cell === 'string' ? cell : cell.value;
      const derivedAddress = `${columnName(columnIndex)}${rowIndex + 1}`;
      const address = structured?.cell ?? derivedAddress;
      if (addresses.has(address)) {
        warnings.push({
          kind: 'parsing',
          message: `工作表 ${sheet} 存在重复单元格地址 ${address}，仅采用首个值`,
          anchor: createAnchor(side, document.path, {
            path: table.path,
            line: structured?.line ?? tableLine + rowIndex,
            page: table.page,
            sheet,
            cell: address,
            excerpt: value,
          }),
        });
        return;
      }
      addresses.add(address);
      parsedRow.push({
        value,
        address,
        row: rowIndex,
        column: columnIndex,
        anchor: createAnchor(side, document.path, {
          path: table.path,
          line: structured?.line ?? tableLine + rowIndex,
          page: table.page,
          sheet,
          cell: address,
          excerpt: structured?.excerpt ?? value,
        }),
      });
    });
    rows.push(parsedRow);
  });
  return {
    index,
    key: normalizeText(table.sheet ?? table.id ?? `表${index + 1}`),
    sheet,
    anchor: tableAnchor,
    rows,
  };
}

export function normalizeFileName(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/^[《「『"']+|[》」』"']+$/g, '')
    .replace(/^\.\//, '')
    .replace(/\\/g, '/')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export function explicitFiles(
  side: DocumentSide,
  document: SemanticDocument,
  entries: readonly FileEntry[],
): NamedFile[] {
  const files: NamedFile[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const name = entry.name.trim().replace(/^[《「『"']+|[》」』"']+$/g, '');
    const normalized = normalizeFileName(name);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    files.push({
      name,
      normalized,
      anchor: createAnchor(side, document.path, {
        path: entry.path,
        line: entry.line,
        page: entry.page,
        sheet: entry.sheet,
        cell: entry.cell,
        excerpt: entry.excerpt ?? name,
      }),
    });
  }
  return files;
}

export function extractReferences(lines: AnchoredLine[], document: SemanticDocument, side: DocumentSide): NamedFile[] {
  const files: NamedFile[] = [];
  const add = (rawName: string, anchor: SourceAnchor): void => {
    for (const piece of rawName.split(/[、]/)) {
      const name = piece
        .trim()
        .replace(/^[《「『"']+|[》」』"']+$/g, '')
        .replace(/[，。；;]+$/, '')
        .trim();
      const normalized = normalizeFileName(name);
      if (normalized) files.push({ name, normalized, anchor });
    }
  };
  for (const line of lines) {
    const text = line.text;
    const patterns = [
      /附件\s*[零〇一二三四五六七八九十0-9]*\s*[：:]?\s*[《「『"]([^》」』"\n]+)[》」』"]/g,
      /附件\s*[零〇一二三四五六七八九十0-9]*\s*[：:]\s*([^\n，。；;]+)/g,
      /(?:详见|参见|请见|见)\s*[《]([^》\n]+)[》]/g,
      /[\w\u4e00-\u9fa5（）()\-]+\.(?:pdf|docx?|xlsx?|xls|png|jpe?g|zip)/gi,
    ];
    for (const pattern of patterns) {
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) {
        add(match[1] ?? match[0], line.anchor);
      }
    }
  }
  files.push(...explicitFiles(side, document, document.references ?? []));
  const deduplicated: NamedFile[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    if (seen.has(file.normalized)) continue;
    seen.add(file.normalized);
    deduplicated.push(file);
  }
  return deduplicated;
}

export function inputWarningDrafts(side: DocumentSide, document: SemanticDocument): WarningDraft[] {
  return (document.warnings ?? []).map((warning: DocumentWarning) => {
    const hasAnchor =
      warning.path !== undefined ||
      warning.line !== undefined ||
      warning.page !== undefined ||
      warning.sheet !== undefined ||
      warning.cell !== undefined ||
      warning.excerpt !== undefined;
    return {
      kind: warning.kind,
      message: warning.message,
      ...(hasAnchor
        ? {
            anchor: createAnchor(side, document.path, {
              path: warning.path,
              line: warning.line,
              page: warning.page,
              sheet: warning.sheet,
              cell: warning.cell,
              excerpt: warning.excerpt,
            }),
          }
        : {}),
    };
  });
}

export function parseDocument(side: DocumentSide, input: SemanticDocument): ParsedDocument {
  const warnings = inputWarningDrafts(side, input);
  const invalidDates: DateMention[] = [];
  const lines = buildLines(side, input);
  const clauses = splitClauses(lines);
  enrichClauses(clauses, warnings, invalidDates);
  const tables = (input.tables ?? []).map((table, index) =>
    parseTable(side, input, table, index, warnings),
  );
  return {
    side,
    input,
    clauses,
    tables,
    ...(input.attachments !== undefined
      ? { attachments: explicitFiles(side, input, input.attachments) }
      : {}),
    references: extractReferences(lines, input, side),
    warnings,
    invalidDates,
  };
}
