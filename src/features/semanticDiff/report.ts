import type {
  ChangeType,
  ClauseAlignment,
  ConsistencyIssue,
  DocumentSide,
  SemanticCategory,
  SemanticDiffResult,
  SourceAnchor,
  SourcedValue,
} from './types';

const CHANGE_LABELS: Record<ChangeType | 'unchanged', string> = {
  added: '新增',
  deleted: '删除',
  modified: '修改',
  unchanged: '未变化',
};

const CATEGORY_LABELS: Record<SemanticCategory, string> = {
  subject: '主体',
  date: '日期',
  amount: '金额/币种',
  responsibility: '责任/动作',
  deadline: '期限',
};

function escapeMarkdown(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>').replace(/\r/g, '<br>');
}

function sideLabel(side: DocumentSide): string {
  return side === 'left' ? '左' : '右';
}

export function formatSourceAnchor(anchor: SourceAnchor): string {
  const location: string[] = [`${sideLabel(anchor.side)}:${anchor.path}#L${anchor.line}`];
  if (anchor.page !== undefined) location.push(`第${anchor.page}页`);
  if (anchor.sheet !== undefined) location.push(`工作表=${anchor.sheet}`);
  if (anchor.cell !== undefined) location.push(`单元格=${anchor.cell}`);
  if (anchor.segmentId !== undefined) location.push(`分段=${anchor.segmentId}`);
  const excerpt = anchor.excerpt ? `；原文“${anchor.excerpt}”` : '';
  return escapeMarkdown(`${location.join('，')}${excerpt}`);
}

function formatOptionalAnchor(anchor: SourceAnchor | undefined): string {
  return anchor ? formatSourceAnchor(anchor) : '—';
}

function formatOptionalValue(value: SourcedValue | undefined): string {
  if (!value) return '—';
  return `${escapeMarkdown(value.value)}<br>${formatSourceAnchor(value.anchor)}`;
}

function clauseLabel(clause: ClauseAlignment): string {
  const number = clause.number ? `第${clause.number}条` : '';
  const title = clause.title ?? '';
  return escapeMarkdown([number, title].filter(Boolean).join(' ') || clause.id);
}

function semanticDetail(
  normalized: string | undefined,
  currency: string | undefined,
): string {
  return [normalized, currency].filter((value) => value !== undefined && value !== '').join(' / ') || '—';
}

function issueAnchors(issue: ConsistencyIssue): string {
  const primary = [issue.left, issue.right].filter(
    (anchor): anchor is SourceAnchor => anchor !== undefined,
  );
  return [...primary, ...issue.relatedAnchors].map(formatSourceAnchor).join('<br>') || '—';
}

/** Export a stable Markdown report. It intentionally contains no generation timestamp. */
export function exportMarkdownReport(result: SemanticDiffResult): string {
  const lines: string[] = [
    '# 文档语义差异与一致性报告',
    '',
    `- 左侧文档：${escapeMarkdown(result.leftPath)}`,
    `- 右侧文档：${escapeMarkdown(result.rightPath)}`,
    `- 完整性：${result.incomplete ? '不完整（存在输入或解析警告）' : '未收到截断、OCR 或解析警告'}`,
    `- 声明：${result.disclaimer}`,
    '',
    '## 摘要',
    '',
    '| 指标 | 数量 |',
    '| --- | ---: |',
    `| 新增条款 | ${result.summary.clausesAdded} |`,
    `| 删除条款 | ${result.summary.clausesDeleted} |`,
    `| 修改条款 | ${result.summary.clausesModified} |`,
    `| 语义变化 | ${result.summary.semanticChanges} |`,
    `| 表格单元格变化 | ${result.summary.tableCellChanges} |`,
    `| 附件/引用变化 | ${result.summary.fileChanges} |`,
    `| 明确冲突/错误 | ${result.summary.errors} |`,
    `| 需人工复核 | ${result.summary.reviews} |`,
    `| 警告 | ${result.summary.warnings} |`,
    '',
    '## 条款对齐',
    '',
  ];

  if (result.clauses.length === 0) {
    lines.push('未识别到可对齐的条款；这不代表文档不存在内容或问题。', '');
  } else {
    lines.push('| 状态 | 条款 | 左侧来源 | 右侧来源 |', '| --- | --- | --- | --- |');
    for (const clause of result.clauses) {
      lines.push(
        `| ${CHANGE_LABELS[clause.changeType]} | ${clauseLabel(clause)} | ${formatOptionalAnchor(clause.left?.anchor)} | ${formatOptionalAnchor(clause.right?.anchor)} |`,
      );
    }
    lines.push('');
  }

  lines.push('## 主体、日期、金额、责任与期限变化', '');
  if (result.changes.length === 0) {
    lines.push('未触发已实现的语义变化规则；未识别不等于没有变化。', '');
  } else {
    lines.push(
      '| 类型 | 字段 | 状态 | 左侧原值/来源 | 右侧原值/来源 | 左规范化值/币种 | 右规范化值/币种 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const change of result.changes) {
      lines.push(
        `| ${CATEGORY_LABELS[change.category]} | ${escapeMarkdown(change.field)} | ${CHANGE_LABELS[change.changeType]} | ${formatOptionalValue(change.left)} | ${formatOptionalValue(change.right)} | ${escapeMarkdown(semanticDetail(change.normalizedLeft, change.currencyLeft))} | ${escapeMarkdown(semanticDetail(change.normalizedRight, change.currencyRight))} |`,
      );
    }
    lines.push('');
  }

  lines.push('## 表格单元格差异', '');
  const changedTables = result.tables.filter(
    (table) => table.changeType !== 'unchanged' || table.cells.length > 0,
  );
  if (changedTables.length === 0) {
    lines.push('未识别到表格单元格变化；未提供或无法解析的表格不在此结论范围内。', '');
  }
  for (const table of changedTables) {
    lines.push(
      `### ${escapeMarkdown(table.sheet)}（${CHANGE_LABELS[table.changeType]}）`,
      '',
      `- 左侧表格：${formatOptionalAnchor(table.left)}`,
      `- 右侧表格：${formatOptionalAnchor(table.right)}`,
      '',
    );
    if (table.cells.length > 0) {
      lines.push(
        '| 单元格 | 状态 | 左侧原值/来源 | 右侧原值/来源 |',
        '| --- | --- | --- | --- |',
      );
      for (const cell of table.cells) {
        lines.push(
          `| ${escapeMarkdown(cell.cell)} | ${CHANGE_LABELS[cell.changeType]} | ${formatOptionalValue(cell.left)} | ${formatOptionalValue(cell.right)} |`,
        );
      }
      lines.push('');
    }
  }

  lines.push('## 附件与引用文件变化', '');
  if (result.files.length === 0) {
    lines.push('未识别到附件/引用文件增删；清单未知时不能据此认定文件齐备。', '');
  } else {
    lines.push(
      '| 类别 | 状态 | 文件 | 左侧来源 | 右侧来源 |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const file of result.files) {
      lines.push(
        `| ${file.kind === 'attachment' ? '附件' : '引用'} | ${CHANGE_LABELS[file.changeType]} | ${escapeMarkdown(file.name)} | ${formatOptionalAnchor(file.left)} | ${formatOptionalAnchor(file.right)} |`,
      );
    }
    lines.push('');
  }

  lines.push('## 一致性检查与人工复核', '');
  if (result.issues.length === 0) {
    lines.push('未触发已实现的一致性规则；这不代表文档不存在其他冲突、缺失或风险。', '');
  } else {
    lines.push('| 级别 | 规则 | 说明 | 来源 |', '| --- | --- | --- | --- |');
    for (const issue of result.issues) {
      lines.push(
        `| ${issue.severity === 'error' ? '明确冲突/错误' : '需复核'} | ${issue.code} | ${escapeMarkdown(issue.message)} | ${issueAnchors(issue)} |`,
      );
    }
    lines.push('');
  }

  lines.push('## 截断、OCR 与解析警告', '');
  if (result.warnings.length === 0) {
    lines.push('未收到截断、OCR、解析或其他输入警告。', '');
  } else {
    lines.push('| 侧别 | 类型 | 说明 | 来源 |', '| --- | --- | --- | --- |');
    for (const warning of result.warnings) {
      lines.push(
        `| ${sideLabel(warning.side)} | ${warning.kind} | ${escapeMarkdown(warning.message)} | ${formatOptionalAnchor(warning.anchor)} |`,
      );
    }
    lines.push('');
  }

  lines.push(
    '## 复核边界',
    '',
    '本报告只反映已提供文本、表格、附件清单及确定性规则的识别结果。OCR、截断、解析失败、未识别表达和未知附件清单均可能限制结论。请结合原文人工复核；本报告不构成法律意见。',
    '',
  );
  return lines.join('\n');
}

export function semanticDiffToMarkdown(result: SemanticDiffResult): string {
  return exportMarkdownReport(result);
}

export const toMarkdown = exportMarkdownReport;
