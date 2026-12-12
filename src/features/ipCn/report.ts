import { runIpQa } from './qa';
import type {
  IpEvidenceDate,
  IpQaInput,
  IpQaReport,
  IpResolvedEvidenceDate,
  IpSourceRef,
  IpTimelineEntry,
  PatentClaimChartResult,
  TrademarkComparisonResult,
  TrademarkImageMetadata,
  TrademarkSign,
} from './types';

function md(value: string | number | undefined): string {
  if (value === undefined || value === '') return '—';
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n|\r/g, '<br>');
}

function sourceIds(sources: readonly IpSourceRef[] | undefined): string {
  return sources?.length ? sources.map((source) => source.id).join('、') : '—';
}

function reviewLabel(review: { status: string; subjectRevision: number } | undefined): string {
  return review ? `${review.status}@r${review.subjectRevision}` : '—';
}

function dateLabel(date: IpEvidenceDate): string {
  if (date.kind === 'unknown') return `${date.raw || '未提供'}（未知：${date.reason}）`;
  return `${date.raw}（${date.kind}）`;
}

function resolvedDateLabel(date: IpResolvedEvidenceDate): string {
  return `${dateLabel(date.date)}${date.orderable ? '' : '；不可排序'}`;
}

function renderQa(lines: string[], qa: IpQaReport): void {
  lines.push('## 结构化 QA', '');
  lines.push(`- 待复核决定数：${qa.pendingReviewCount}`);
  lines.push(`- 说明：${qa.disclaimer}`, '');
  if (qa.issues.length) {
    lines.push('| 级别 | 代码 | 说明 | 关联项 |', '| --- | --- | --- | --- |');
    for (const item of qa.issues) {
      lines.push(`| ${item.severity} | ${md(item.code)} | ${md(item.message)} | ${md(item.relatedIds?.join('、'))} |`);
    }
  } else {
    lines.push('未触发已实现的 QA 规则；这不表示材料已经完备。');
  }
  lines.push('', '## 来源清单', '');
  if (qa.sources.length) {
    lines.push(
      '| 来源 ID | 质量 | 定位 | URI | SHA-256 | OCR | 截断 | 原文摘录 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const source of qa.sources) {
      lines.push(`| ${md(source.id)} | ${source.quality} | ${md(source.locator)} | ${md(source.uri)} | ${md(source.sha256)} | ${source.ocr || source.quality === 'ocr' ? '是' : '否'} | ${source.truncated ? '是' : '否'} | ${md(source.excerpt)} |`);
    }
  } else {
    lines.push('未提供来源。');
  }
  lines.push('', '## 来源质量、OCR 与截断警告', '');
  if (qa.warnings.length) {
    lines.push('| 来源 ID | 类型 | 警告 |', '| --- | --- | --- |');
    for (const warning of qa.warnings) {
      lines.push(`| ${md(warning.sourceId)} | ${warning.code} | ${md(warning.message)} |`);
    }
  } else {
    lines.push('未收到来源质量、OCR 或截断警告；未收到警告不替代人工核验。');
  }
  lines.push('');
}

function renderPatent(lines: string[], result: PatentClaimChartResult): void {
  lines.push('## 专利权利要求材料', '');
  lines.push(`- 专利标识：${md(result.patentId)}`);
  lines.push(`- 所选权利要求：${md(result.selectedClaimId ?? '未选择')}`);
  lines.push(`- 定位规范化：${result.normalization}`);
  lines.push(`- 边界：${result.disclaimer}`, '');
  lines.push('| 权利要求 ID | 编号 | 类型 | 引用编号 | 修订 | 确认 |', '| --- | --- | --- | --- | ---: | --- |');
  for (const claim of result.claims) {
    lines.push(`| ${md(claim.id)} | ${md(claim.claimNumber)} | ${claim.kind} | ${md(claim.references?.join('、'))} | ${claim.revision} | ${md(reviewLabel(claim.confirmation))} |`);
  }
  lines.push('', '### 完整原文与候选分段', '');
  if (!result.segmentation) {
    lines.push('尚未满足显式选择和当前修订确认条件，未生成对照候选。', '');
  } else {
    lines.push(`完整原文：${md(result.segmentation.originalText)}`, '');
    lines.push(`候选边界数：${result.segmentation.boundaries.length}。偏移采用 UTF-16，start 包含、end 不包含。`, '');
    if (result.segmentation.candidates.length) {
      lines.push('| 候选 ID | 顺序 | start | end | 候选原文 | 来源 |', '| --- | ---: | ---: | ---: | --- | --- |');
      for (const element of result.segmentation.candidates) {
        lines.push(`| ${md(element.id)} | ${element.index} | ${element.start} | ${element.end} | ${md(element.text)} | ${md(element.source.id)} |`);
      }
    } else {
      lines.push('没有非空候选分段。');
    }
    lines.push('', '### 对照材料定位表', '');
    if (result.rows.length) {
      lines.push('| 候选要素 | 材料 | 状态 | 定位依据 | 材料原文 | 来源 | 复核 | 备注 |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
      for (const row of result.rows) {
        lines.push(`| ${md(row.element.id)} | ${md(row.materialId)} | ${row.status} | ${md(row.basis)} | ${md(row.materialExcerpt)} | ${md(row.source?.id)} | ${md(reviewLabel(row.review))} | ${md(row.note)} |`);
      }
    } else {
      lines.push('没有对照定位行；这可能来自空候选、空材料或前置条件未满足。');
    }
    lines.push('');
  }
}

function imageRow(side: 'left' | 'right', image: TrademarkImageMetadata | undefined): string {
  if (!image) return `| ${side} | 未提供 | — | — | — | — | — | — |`;
  return `| ${side} | ${md(image.uri)} | ${image.mimeType} | ${image.width} | ${image.height} | ${image.byteLength} | ${md(image.sha256)} | ${md(image.source.id)} |`;
}

function renderSignText(lines: string[], side: 'left' | 'right', sign: TrademarkSign): void {
  lines.push(`| ${side} | ${md(sign.id)} | ${md(sign.text)} | ${sign.text?.trim() ? md(sign.text.normalize('NFKC')) : '—'} | ${sign.revision} | ${md(reviewLabel(sign.review))} |`);
}

function renderTrademark(lines: string[], result: TrademarkComparisonResult): void {
  lines.push('## 商标材料对比', '');
  lines.push(`- 边界：${result.disclaimer}`, '');
  lines.push('| 侧别 | 标识 ID | 文字原文 | NFKC 展示 | 修订 | 复核 |', '| --- | --- | --- | --- | ---: | --- |');
  renderSignText(lines, 'left', result.left);
  renderSignText(lines, 'right', result.right);
  lines.push('', '### 明确规范化文字结果', '');
  lines.push(`- 规范化步骤：${result.text.normalization.join(' → ')}`);
  lines.push(`- 左规范化值：${md(result.text.leftNormalized)}`);
  lines.push(`- 右规范化值：${md(result.text.rightNormalized)}`);
  lines.push(`- 文字相同性：${result.text.status}`, '');
  lines.push('### 商品/服务与分类版本', '');
  lines.push('| 侧别 | 项目 ID | 类别 | 分类版本 |', '| --- | --- | ---: | --- |');
  for (const item of result.classifications) {
    lines.push(`| ${item.side} | ${md(item.itemId)} | ${item.classNumber} | ${md(item.classificationVersion)} |`);
  }
  lines.push('');
  if (result.goodsRows.length) {
    lines.push('| 结果 | 类别 | 分类版本 | 左项目/描述 | 右项目/描述 | 来源 |', '| --- | ---: | --- | --- | --- | --- |');
    for (const row of result.goodsRows) {
      lines.push(`| ${row.kind} | ${row.classNumber} | ${md(row.classificationVersion)} | ${md(row.leftItemId)}：${md(row.leftDescription)} | ${md(row.rightItemId)}：${md(row.rightDescription)} | ${md(sourceIds(row.sources))} |`);
    }
  } else {
    lines.push('没有符合相同类别及相同分类版本前提的比较行；分类版本记录仍在上方完整保留。');
  }
  lines.push('', '### 图样元数据', '');
  lines.push('仅列示已提供图样的真实元数据，不生成图样内容判断。', '');
  lines.push('| 侧别 | URI | MIME | 宽 | 高 | 字节数 | SHA-256 | 来源 |', '| --- | --- | --- | ---: | ---: | ---: | --- | --- |');
  lines.push(imageRow('left', result.left.image));
  lines.push(imageRow('right', result.right.image));
  lines.push('');
}

function timelineRow(entry: IpTimelineEntry): string {
  const event = entry.event;
  return `| ${md(event.id)} | ${md(event.workId)} | ${event.kind} | ${md(event.assertionKey)} | ${md(resolvedDateLabel(entry.occurredAt))} | ${md(resolvedDateLabel(entry.capturedAt))} | ${md(resolvedDateLabel(entry.recordedAt))} | ${md(sourceIds(event.sources))} | ${event.revision} | ${md(reviewLabel(event.review))} |`;
}

function renderWork(lines: string[], result: Extract<IpQaInput, { kind: 'work' }>['result']): void {
  lines.push('## 作品证据时间线', '');
  lines.push(`- 边界：${result.disclaimer}`, '');
  if (result.entries.length) {
    lines.push('| 事件 ID | 作品 | 事件类型 | 主张键 | 事件时间 | 抓取时间 | 记录时间 | 来源 | 修订 | 复核 |', '| --- | --- | --- | --- | --- | --- | --- | --- | ---: | --- |');
    for (const entry of result.entries) lines.push(timelineRow(entry));
  } else {
    lines.push('未提供事件。');
  }
  lines.push('', '### 日期冲突并列项', '');
  if (result.conflicts.length) {
    lines.push('| 冲突 ID | 事件类型 | 事件与原始日期 |', '| --- | --- | --- |');
    for (const conflict of result.conflicts) {
      lines.push(`| ${md(conflict.id)} | ${conflict.kind} | ${md(conflict.dates.map((item) => `${item.eventId}=${item.raw}`).join('；'))} |`);
    }
  } else {
    lines.push('未识别到可排序日期之间的不相容冲突；未知日期不参与此判断。');
  }
  lines.push('', '### 最早的有来源主张', '');
  if (result.earliest.status === 'answered' && result.earliest.assertion) {
    const assertion = result.earliest.assertion;
    lines.push(`- 事件：${md(assertion.eventId)}`);
    lines.push(`- 原始日期及精度：${md(dateLabel(assertion.date))}`);
    lines.push(`- 来源：${md(sourceIds(assertion.sources))}`);
  } else if (result.earliest.status === 'ambiguous') {
    lines.push('多个主张在已声明日期精度下都可能最早，故不选定单项：', '');
    for (const candidate of result.earliest.candidates) {
      lines.push(`- ${md(candidate.eventId)}：${md(dateLabel(candidate.date))}；来源 ${md(sourceIds(candidate.sources))}`);
    }
  } else {
    lines.push('没有可排序的有来源日期主张。');
  }
  lines.push('', `- 因无来源而排除：${md(result.earliest.excludedUnsourcedEventIds.join('、'))}`);
  lines.push(`- 因日期未知而排除：${md(result.earliest.excludedUnknownDateEventIds.join('、'))}`, '');
}

/** Stable Markdown: no clock, random id, model output or external lookup is used. */
export function renderIpReviewMarkdown(input: IpQaInput): string {
  const qa = runIpQa(input);
  const title = input.kind === 'patent' ? '专利权利要求来源核查'
    : input.kind === 'trademark' ? '商标材料来源核查' : '作品证据来源核查';
  const lines: string[] = [
    `# ${title}报告`,
    '',
    '本报告仅呈现确定性材料处理、来源定位与人工复核状态，不构成法律意见。',
    '',
  ];
  if (input.kind === 'patent') renderPatent(lines, input.result);
  else if (input.kind === 'trademark') renderTrademark(lines, input.result);
  else renderWork(lines, input.result);
  renderQa(lines, qa);
  return lines.join('\n');
}

export const renderIpCnMarkdown = renderIpReviewMarkdown;
export const generateIpReviewReport = renderIpReviewMarkdown;
