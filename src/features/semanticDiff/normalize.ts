import type { DocumentSide, SourceAnchor } from "./types";

export function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\s，。；：、,.!?！？;:"'“”‘’（）()【】\[\]<>《》「」『』]/g, '')
    .toLowerCase();
}

export function normalizeExcerpt(value: string): string {
  const normalized = value.trim().replace(/\s+/g, ' ');
  return normalized.length > 240 ? `${normalized.slice(0, 239)}…` : normalized;
}

export function createAnchor(
  side: DocumentSide,
  defaultPath: string,
  options: {
    path?: string;
    line?: number;
    page?: number;
    sheet?: string;
    cell?: string;
    excerpt?: string;
    segmentId?: string;
  } = {},
): SourceAnchor {
  const anchor: SourceAnchor = {
    side,
    path: options.path ?? defaultPath,
    line: Math.max(1, Math.floor(options.line ?? 1)),
    excerpt: normalizeExcerpt(options.excerpt ?? ''),
  };
  if (options.page !== undefined) anchor.page = options.page;
  if (options.sheet !== undefined) anchor.sheet = options.sheet;
  if (options.cell !== undefined) anchor.cell = options.cell;
  if (options.segmentId !== undefined) anchor.segmentId = options.segmentId;
  return anchor;
}

export function chineseInteger(value: string): string | undefined {
  const normalized = value
    .normalize('NFKC')
    .replace(/[〇零]/g, '零')
    .replace(/两/g, '二')
    .replace(/[壹貳]/g, (char) => (char === '壹' ? '一' : '二'))
    .replace(/贰/g, '二')
    .replace(/叁/g, '三')
    .replace(/肆/g, '四')
    .replace(/伍/g, '五')
    .replace(/陆/g, '六')
    .replace(/柒/g, '七')
    .replace(/捌/g, '八')
    .replace(/玖/g, '九')
    .replace(/拾/g, '十')
    .replace(/佰/g, '百')
    .replace(/仟/g, '千')
    .replace(/萬/g, '万')
    .replace(/億/g, '亿');
  const digits: Record<string, bigint> = {
    零: 0n,
    一: 1n,
    二: 2n,
    三: 3n,
    四: 4n,
    五: 5n,
    六: 6n,
    七: 7n,
    八: 8n,
    九: 9n,
  };
  const smallUnits: Record<string, bigint> = { 十: 10n, 百: 100n, 千: 1000n };
  let total = 0n;
  let section = 0n;
  let pending = 0n;
  let sawDigit = false;
  for (const char of normalized) {
    const digit = digits[char];
    if (digit !== undefined) {
      pending = digit;
      sawDigit = true;
      continue;
    }
    const smallUnit = smallUnits[char];
    if (smallUnit !== undefined) {
      section += (pending === 0n ? 1n : pending) * smallUnit;
      pending = 0n;
      sawDigit = true;
      continue;
    }
    if (char === '万' || char === '亿') {
      section += pending;
      pending = 0n;
      total += section * (char === '万' ? 10000n : 100000000n);
      section = 0n;
      sawDigit = true;
      continue;
    }
    return undefined;
  }
  return sawDigit ? (total + section + pending).toString() : undefined;
}

export function canonicalDecimal(value: string): string | undefined {
  const compact = value.replace(/,/g, '').trim();
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(compact)) return undefined;
  const negative = compact.startsWith('-');
  const unsigned = compact.replace(/^[+-]/, '');
  const [integerPart = '0', fractionPart = ''] = unsigned.split('.');
  const integer = integerPart.replace(/^0+(?=\d)/, '');
  const fraction = fractionPart.replace(/0+$/, '');
  const result = `${integer}${fraction.length > 0 ? `.${fraction}` : ''}`;
  return negative && result !== '0' ? `-${result}` : result;
}

export function multiplyDecimal(value: string, zeros: number): string {
  const negative = value.startsWith('-');
  const unsigned = value.replace(/^[+-]/, '');
  const [integer = '0', fraction = ''] = unsigned.split('.');
  const digits = `${integer}${fraction}`.replace(/^0+(?=\d)/, '');
  const scale = Math.max(0, fraction.length - zeros);
  const shifted = `${digits}${'0'.repeat(Math.max(0, zeros - fraction.length))}`;
  const splitAt = Math.max(1, shifted.length - scale);
  const whole = shifted.slice(0, splitAt).replace(/^0+(?=\d)/, '') || '0';
  const decimal = scale > 0 ? shifted.slice(-scale).replace(/0+$/, '') : '';
  const result = `${whole}${decimal ? `.${decimal}` : ''}`;
  return negative && result !== '0' ? `-${result}` : result;
}

export function addDecimals(left: string, right: string): string {
  const leftNegative = left.startsWith('-');
  const rightNegative = right.startsWith('-');
  const leftUnsigned = left.replace(/^[+-]/, '');
  const rightUnsigned = right.replace(/^[+-]/, '');
  const [leftInteger = '0', leftFraction = ''] = leftUnsigned.split('.');
  const [rightInteger = '0', rightFraction = ''] = rightUnsigned.split('.');
  const scale = Math.max(leftFraction.length, rightFraction.length);
  const leftIntegerValue = BigInt(
    `${leftInteger}${leftFraction}${'0'.repeat(scale - leftFraction.length)}`,
  );
  const rightIntegerValue = BigInt(
    `${rightInteger}${rightFraction}${'0'.repeat(scale - rightFraction.length)}`,
  );
  const signedLeft = leftNegative ? -leftIntegerValue : leftIntegerValue;
  const signedRight = rightNegative ? -rightIntegerValue : rightIntegerValue;
  const sum = signedLeft + signedRight;
  const negative = sum < 0n;
  const digits = (negative ? -sum : sum).toString().padStart(scale + 1, '0');
  const whole = scale === 0 ? digits : digits.slice(0, -scale);
  const fraction = scale === 0 ? '' : digits.slice(-scale).replace(/0+$/, '');
  const normalized = `${whole.replace(/^0+(?=\d)/, '')}${fraction ? `.${fraction}` : ''}`;
  return negative && normalized !== '0' ? `-${normalized}` : normalized;
}

export function parseClauseNumber(value: string): string | undefined {
  const compact = value.replace(/\s/g, '');
  if (/^\d+(?:\.\d+)*$/.test(compact)) {
    return compact
      .split('.')
      .map((part) => part.replace(/^0+(?=\d)/, ''))
      .join('.');
  }
  return chineseInteger(compact);
}

export function cleanTitle(value: string): string {
  return value
    .trim()
    .replace(/^[：:、.．\-—]\s*/, '')
    .replace(/[。；;]+$/, '')
    .trim();
}

export function parseHeading(text: string): { number?: string; title?: string } | undefined {
  const trimmed = text.trim();
  const article =
    /^第\s*([0-9]+|[零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟萬]+)\s*条\s*(.*)$/.exec(
      trimmed,
    );
  if (article) {
    const number = parseClauseNumber(article[1] ?? '');
    return { ...(number ? { number } : {}), ...(cleanTitle(article[2] ?? '') ? { title: cleanTitle(article[2] ?? '') } : {}) };
  }
  const arabic = /^(\d+(?:\.\d+)*)\s*[、．.]\s*(.+)$/.exec(trimmed);
  const decimalSection = /^(\d+\.\d+(?:\.\d+)*)\s+(.+)$/.exec(trimmed);
  const numbered = decimalSection ?? arabic;
  if (numbered) {
    const number = parseClauseNumber(numbered[1] ?? '');
    const title = cleanTitle(numbered[2] ?? '');
    return { ...(number ? { number } : {}), ...(title ? { title } : {}) };
  }
  const chineseList = /^([一二三四五六七八九十百千万两]+)、\s*(.+)$/.exec(trimmed);
  if (chineseList) {
    const number = parseClauseNumber(chineseList[1] ?? '');
    const title = cleanTitle(chineseList[2] ?? '');
    return { ...(number ? { number } : {}), ...(title ? { title } : {}) };
  }
  const bracketed = /^【([^】]{1,40})】$/.exec(trimmed);
  if (bracketed) return { title: cleanTitle(bracketed[1] ?? '') };
  if (
    trimmed.length >= 2 &&
    trimmed.length <= 40 &&
    !/[。；;，,：:]/.test(trimmed) &&
    !/应当|必须|不得|严禁|禁止|\s应\s/.test(trimmed) &&
    /(?:条款|责任|义务|方式|期限|范围|内容|要求|标准|约定|付款与结算|交付与验收|争议解决|合同生效|不可抗力|附则|附件)$/.test(
      trimmed,
    )
  ) {
    return { title: cleanTitle(trimmed) };
  }
  return undefined;
}

