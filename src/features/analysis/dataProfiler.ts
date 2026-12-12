export interface DataColumnProfile {
  name: string;
  type: 'number' | 'date' | 'boolean' | 'text';
  nonNull: number;
  missing: number;
  unique: number;
  min?: number | string;
  max?: number | string;
  sum?: number;
  mean?: number;
  outliers: number[];
}

export interface AnalysisGroup {
  group: string;
  count: number;
  sum?: number;
  avg?: number;
  min?: number;
  max?: number;
}

export interface AnalysisResult {
  groups: AnalysisGroup[];
  trace: string[];
  chartData: { labels: string[]; values: number[] };
  totalRows: number;
}

export type AnalysisOperation = 'count' | 'sum' | 'avg' | 'min' | 'max';

export function parseAnalysisNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string' || !value.trim()) return null;
  let text = value.trim().replace(/[，,\s$¥€£%]/g, '');
  if (/^\(.*\)$/.test(text)) text = '-' + text.slice(1, -1);
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseAnalysisDate(value: unknown): number | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim().replace(/[年.]/g, '-').replace(/月/g, '-').replace(/日/g, '');
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function columnType(values: unknown[]): 'number' | 'date' | 'boolean' | 'text' {
  const present = values.filter((value) => value !== null && value !== undefined && String(value).trim() !== '');
  if (!present.length) return 'text';
  const numeric = present.filter((value) => parseAnalysisNumber(value) !== null).length;
  if (numeric / present.length >= 0.8) return 'number';
  const dates = present.filter((value) => parseAnalysisDate(value) !== null).length;
  if (dates / present.length >= 0.8) return 'date';
  const booleans = present.filter((value) => /^(true|false|yes|no|是|否|0|1)$/i.test(String(value).trim())).length;
  return booleans / present.length >= 0.8 ? 'boolean' : 'text';
}

export function profileAnalysisRows(rows: Array<Record<string, unknown>>): { profiles: DataColumnProfile[]; duplicates: number } {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const seen = new Set<string>();
  let duplicates = 0;
  for (const row of rows) {
    const key = JSON.stringify(row);
    if (seen.has(key)) duplicates += 1;
    seen.add(key);
  }
  const profiles = names.map((name): DataColumnProfile => {
    const values = rows.map((row) => row[name]);
    const present = values.filter((value) => value !== null && value !== undefined && String(value).trim() !== '');
    const type = columnType(values);
    const profile: DataColumnProfile = {
      name,
      type,
      nonNull: present.length,
      missing: rows.length - present.length,
      unique: new Set(present.map((value) => String(value))).size,
      outliers: [],
    };
    if (type === 'number') {
      const numbers = present.map(parseAnalysisNumber).filter((value): value is number => value !== null).sort((a, b) => a - b);
      if (numbers.length) {
        const sum = numbers.reduce((total, value) => total + value, 0);
        profile.min = numbers[0];
        profile.max = numbers[numbers.length - 1];
        profile.sum = sum;
        profile.mean = sum / numbers.length;
        const q1 = numbers[Math.floor((numbers.length - 1) * 0.25)];
        const q3 = numbers[Math.floor((numbers.length - 1) * 0.75)];
        const iqr = q3 - q1;
        const low = q1 - 1.5 * iqr;
        const high = q3 + 1.5 * iqr;
        profile.outliers = numbers.filter((value) => value < low || value > high);
      }
    } else if (type === 'date') {
      const dates = present.map(parseAnalysisDate).filter((value): value is number => value !== null).sort((a, b) => a - b);
      if (dates.length) {
        profile.min = new Date(dates[0]).toISOString().slice(0, 10);
        profile.max = new Date(dates[dates.length - 1]).toISOString().slice(0, 10);
      }
    } else {
      profile.min = present[0] === undefined ? undefined : String(present[0]);
      profile.max = present[present.length - 1] === undefined ? undefined : String(present[present.length - 1]);
    }
    return profile;
  });
  return { profiles, duplicates };
}

export function runAnalysis(rows: Array<Record<string, unknown>>, options: { groupBy?: string; metric?: string; operation: AnalysisOperation }): AnalysisResult {
  const groups = new Map<string, Array<Record<string, unknown>>>();
  for (const row of rows) {
    const key = options.groupBy ? String(row[options.groupBy] ?? '(空)') : '全部';
    const values = groups.get(key) ?? [];
    values.push(row);
    groups.set(key, values);
  }
  const operation = options.operation;
  const trace = [`ROWS(${rows.length})`, `GROUP BY ${options.groupBy || '(全部)'}`, `${operation.toUpperCase()}${options.metric ? `(${options.metric})` : ''}`];
  const output: AnalysisGroup[] = [...groups.entries()].map(([group, values]) => {
    const numbers = options.metric ? values.map((row) => parseAnalysisNumber(row[options.metric!])).filter((value): value is number => value !== null) : [];
    const result: AnalysisGroup = { group, count: values.length };
    if (operation === 'sum') result.sum = numbers.reduce((total, value) => total + value, 0);
    else if (operation === 'avg') result.avg = numbers.length ? numbers.reduce((total, value) => total + value, 0) / numbers.length : undefined;
    else if (operation === 'min') result.min = numbers.length ? Math.min(...numbers) : undefined;
    else if (operation === 'max') result.max = numbers.length ? Math.max(...numbers) : undefined;
    return result;
  });
  const values = output.map((group) => group.sum ?? group.avg ?? group.min ?? group.max ?? group.count);
  return { groups: output, trace, chartData: { labels: output.map((group) => group.group), values }, totalRows: rows.length };
}

export function analysisToMarkdown(result: AnalysisResult, metric?: string, operation?: AnalysisOperation): string {
  const lines = ['# 可复现数据分析报告', '', `> 数据行数：${result.totalRows}；计算：${operation ?? 'count'}${metric ? `(${metric})` : ''}`, '', '| 分组 | 行数 | 求和 | 平均 | 最小 | 最大 |', '| --- | ---: | ---: | ---: | ---: | ---: |'];
  for (const group of result.groups) {
    lines.push(`| ${group.group} | ${group.count} | ${group.sum ?? '—'} | ${group.avg ?? '—'} | ${group.min ?? '—'} | ${group.max ?? '—'} |`);
  }
  lines.push('', '## 计算过程', '', ...result.trace.map((line) => `- ${line}`));
  return lines.join('\n');
}
