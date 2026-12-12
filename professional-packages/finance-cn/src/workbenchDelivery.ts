import type { FinanceWorkbookCell, FinanceWorkbookSheet, FinanceWorkbookSpec } from './engine-types';
import type { FinanceWorkbenchResult, FinanceWorkbenchRow } from './workbench';

export interface FinanceWorkbenchDeliveryPlan {
  document: { name: string; format: 'docx'; content: { format: 'markdown'; text: string } };
  pdf: { name: string; format: 'pdf'; content: { format: 'markdown'; text: string } };
  workbook: FinanceWorkbookSpec;
}

function text(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function markdownCell(value: unknown): string {
  return text(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function sheet(name: string, columns: string[], rows: FinanceWorkbookCell[][]): FinanceWorkbookSheet {
  return {
    name, columns,
    rows: rows.length ? rows : [['无记录/not-provided', ...Array.from({ length: columns.length - 1 }, () => '—')]],
    // All financial values stay text; the host must not convert identifiers, rates or
    // user-supplied strings into lossy Excel numbers or formulas.
    stringAmountColumns: columns.map((_column, index) => index),
  };
}

function flattenNumeric(value: unknown, path = ''): Array<{ path: string; value: string | null }> {
  if (typeof value === 'string' || value === null) return [{ path, value }];
  if (Array.isArray(value)) return value.flatMap((item, index) => flattenNumeric(item, path ? `${path}[${index}]` : `[${index}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => ['label', 'name', 'notes', 'reason', 'unavailableReason'].includes(key)
      ? []
      : flattenNumeric(item, path ? `${path}.${key}` : key));
  }
  return [];
}

function rowCells(row: FinanceWorkbenchRow): FinanceWorkbookCell[] {
  return [row.id, row.label, row.output, row.value, row.delta, text(row.inputs), row.status, row.reason ?? ''];
}

export function prepareFinanceWorkbenchDelivery(result: FinanceWorkbenchResult): FinanceWorkbenchDeliveryPlan {
  const summaryRows: FinanceWorkbookCell[][] = [
    ['主输出', result.primaryOutput, result.primaryValue, '按当前用户参数正向计算'],
    ...flattenNumeric(result.forward).map((item) => [item.path, item.path, item.value, '现有财管函数输出']),
  ];
  const traceRows = [
    ...result.trace.map((node) => [
      node.nodeId, node.expression, text(node.inputs), node.value, node.scale ?? '—',
      node.sourceRefs.map((ref) => `${ref.kind}:${ref.path}`).join('；'),
    ]),
    ...(result.solve ? [[
      'workbench.solve', result.solve.expression,
      text({ target: result.solve.target, parameter: result.solve.parameter, value: result.solve.value }),
      result.solve.verifiedValue, '—', `user-parameter:${result.solve.parameter}`,
    ]] : []),
  ];
  const solveRows = result.solve ? [[
    result.solve.output, result.solve.parameter, result.solve.target, result.solve.status,
    result.solve.value, result.solve.verifiedValue, result.solve.residual ?? '—',
    result.solve.verification ?? '—', result.solve.iterations ?? '—', result.solve.reason ?? '',
  ]] : [];
  const scenarioRows = result.scenarioRows.map(rowCells);
  const sensitivityRows = result.sensitivityRows.map(rowCells);
  const declarationRows: FinanceWorkbookCell[][] = [
    ['请求ID', result.requestId ?? '—'],
    ['结果指纹', result.fingerprint],
    ['边界', result.boundary],
    ['发布边界', '只生成真实 DOCX/PDF/XLSX；不生成发布 generation、不写月结历史成果、不形成 final'],
    ...result.warnings.map((warning) => ['边界警告', warning]),
  ];
  const workbook: FinanceWorkbookSpec = {
    name: '财管工作台计算底稿.xlsx',
    sheets: [
      sheet('计算摘要', ['项目', '指标', '值', '口径'], summaryRows),
      sheet('公式追溯', ['节点', '公式', '输入', '值', '小数位', '用户参数来源'], traceRows),
      sheet('反求', ['输出', '反求参数', '目标值', '状态', '解', '回代值', '残差', '验证', '迭代数', '原因'], solveRows),
      sheet('情景比较', ['ID', '情景', '输出', '值', '相对基准差额', '实际覆盖参数', '状态', '原因'], scenarioRows),
      sheet('敏感性分析', ['ID', '取值点', '输出', '值', '相对基准差额', '实际覆盖参数', '状态', '原因'], sensitivityRows),
      sheet('声明', ['项目', '内容'], declarationRows),
    ],
  };

  const lines: string[] = [
    '# CPA 财管独立工作台计算底稿',
    '',
    `> ${result.boundary}`,
    '',
    `- 计算器：${result.calculator}`,
    `- 主输出：${result.primaryOutput} = ${text(result.primaryValue)}`,
    `- 结果指纹：${result.fingerprint}`,
    `- 请求 ID：${result.requestId ?? '—'}`,
    '- 发布边界：只生成真实 DOCX/PDF/XLSX；不生成发布 generation，不写月结历史成果，不形成 final。',
    '',
    '## 公式与中间值',
    '',
    '| 节点 | 公式 | 输入 | 值 |',
    '| --- | --- | --- | --- |',
    ...result.trace.map((node) => `| ${markdownCell(node.nodeId)} | ${markdownCell(node.expression)} | ${markdownCell(node.inputs)} | ${markdownCell(node.value)} |`),
  ];
  if (result.warnings.length) {
    lines.push('', '## 边界警告', '', ...result.warnings.map((warning) => `- ${warning}`));
  }
  if (result.solve) {
    lines.push('', '## 公式变形与反求', '', `公式变形：${result.solve.expression}`, '',
      '| 输出 | 反求参数 | 目标 | 状态 | 验证 | 解 | 回代值 | 残差 | 原因 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    lines.push(`| ${markdownCell(result.solve.output)} | ${markdownCell(result.solve.parameter)} | ${markdownCell(result.solve.target)} | ${markdownCell(result.solve.status)} | ${markdownCell(result.solve.verification ?? '—')} | ${markdownCell(result.solve.value)} | ${markdownCell(result.solve.verifiedValue)} | ${markdownCell(result.solve.residual ?? '—')} | ${markdownCell(result.solve.reason ?? '')} |`);
  }
  const appendRows = (title: string, rows: FinanceWorkbenchRow[]): void => {
    if (!rows.length) return;
    lines.push('', `## ${title}`, '', '| ID | 名称 | 输出 | 值 | 相对基准差额 | 实际覆盖参数 | 状态 | 原因 |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const row of rows) {
      lines.push(`| ${markdownCell(row.id)} | ${markdownCell(row.label)} | ${markdownCell(row.output)} | ${markdownCell(row.value)} | ${markdownCell(row.delta)} | ${markdownCell(row.inputs)} | ${markdownCell(row.status)} | ${markdownCell(row.reason ?? '')} |`);
    }
  };
  appendRows('情景比较', result.scenarioRows);
  appendRows('敏感性分析', result.sensitivityRows);
  const markdown = `${lines.join('\n')}\n`;
  return {
    document: { name: '财管工作台计算底稿.docx', format: 'docx', content: { format: 'markdown', text: markdown } },
    pdf: { name: '财管工作台计算底稿.pdf', format: 'pdf', content: { format: 'markdown', text: markdown } },
    workbook,
  };
}
