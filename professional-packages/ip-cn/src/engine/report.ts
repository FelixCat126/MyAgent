import { runIpQa } from './qa';
import { computeTrademarkTextMetrics } from './trademarkSimilarity';
import type {
  IpEvidenceDate,
  IpQaInput,
  IpQaReport,
  IpResolvedEvidenceDate,
  IpSourceRef,
  IpTimelineEntry,
  PatentClaimChartResult,
  PatentProcedureResult,
  TrademarkComparisonResult,
  TrademarkImageMetadata,
  TrademarkSign,
} from './types';

const SOURCE_LIST_HEADING = '## 来源清单';

function md(value: string | number | undefined): string {
  if (value === undefined || value === '') return '—';
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n|\r/g, '<br>');
}

function sourceIds(sources: readonly IpSourceRef[] | undefined): string {
  return sources?.length ? sources.map((source) => source.id).join('、') : '—';
}

function sourceIdentityIds(sources: readonly { sourceId: string; locator: string; sha256: string }[] | undefined): string {
  return sources?.length ? sources.map((source) => `${source.sourceId}@${source.locator}#${source.sha256}`).join('、') : '—';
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
  lines.push(`- 当前未解决 QA：${qa.currentUnresolvedIssues.length}`);
  if (qa.currentReview) {
    lines.push(`- 当前内容修订：r${qa.currentReview.revision}；sourceFingerprint：${qa.currentReview.sourceFingerprint}`);
    lines.push(`- QA pending/acknowledged/rejected/revise-required：${qa.currentReview.pendingIssueCount}/${qa.currentReview.acknowledgedIssueCount}/${qa.currentReview.rejectedIssueCount}/${qa.currentReview.reviseRequiredIssueCount}`);
    lines.push(`- 人工采用 pending/adopt/not-adopt：${qa.currentReview.pendingAdoptionCount}/${qa.currentReview.adoptedCount}/${qa.currentReview.notAdoptedCount}`);
    lines.push(`- 候选完整权项版本数：${qa.currentReview.amendmentVersionCount}；当前唯一采用版本：${qa.currentReview.adoptedAmendmentVersionId ?? '无'}`);
    lines.push(`- 当前 responseFingerprint：${qa.currentReview.responseFingerprint}；答复送达：${qa.currentReview.responseDeliveryStatus}`);
    lines.push(`- final 交付门禁：${qa.currentReview.readyForFinalDelivery ? '通过' : qa.currentReview.finalDeliveryBlockers.join('、')}`);
  }
  lines.push(`- 说明：${qa.disclaimer}`, '');
  if (qa.issues.length) {
    lines.push('| 级别 | 代码 | 当前状态 | 修订 | fingerprint | 说明 | 关联项 |', '| --- | --- | --- | ---: | --- | --- | --- |');
    for (const item of qa.issues) {
      const current = item as typeof item & { status?: string; revision?: number; fingerprint?: string };
      lines.push(`| ${item.severity} | ${md(item.code)} | ${md(current.status)} | ${md(current.revision)} | ${md(current.fingerprint)} | ${md(item.message)} | ${md(item.relatedIds?.join('、'))} |`);
    }
  } else {
    lines.push('未触发已实现的 QA 规则；这不表示材料已经完备。');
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
  lines.push('', SOURCE_LIST_HEADING, '');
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
  lines.push('');
}

function renderProcedure(lines: string[], result: PatentProcedureResult): void {
  lines.push('', '## 专利无效/审查意见答复可追溯工作底稿', '');
  lines.push(`- 案件：${md(result.caseId)}；类型：${result.mode}；内容修订：r${result.currentReview.revision}`);
  lines.push(`- 参考日期：${md(resolvedDateLabel(result.referenceDate))}`);
  lines.push(`- 边界：${result.disclaimer}`, '');
  lines.push('### 引用权利要求技术特征组合', '');
  for (const combination of result.claimCombinations) {
    lines.push(`- ${md(combination.id)}：${md(combination.citedClaimIds.join('、'))}`);
    if (combination.features.length) {
      // GFM tables must be standalone blocks. Without this blank line the table is
      // parsed as continuation text of the preceding bullet in DOCX/PDF renderers.
      lines.push('', '| 组合特征 ID | 来源要素 | 权利要求 | 原文 | 依赖路径 |', '| --- | --- | --- | --- | --- |');
      for (const feature of combination.features) {
        lines.push(`| ${md(feature.id)} | ${md(feature.sourceElementId)} | ${md(feature.claimNumber)} | ${md(feature.text)} | ${md(feature.dependencyPath.join(' → '))} |`);
      }
    }
    lines.push('');
  }
  lines.push('### 双方权利要求解释', '');
  for (const construction of result.claimConstructions) {
    lines.push(`- ${md(construction.id)} / ${md(construction.term)}；双方解释记录：${construction.competing ? '已并列' : '不足'}`);
    for (const interpretation of construction.interpretations) {
      lines.push(`  - ${interpretation.side}：${md(interpretation.text)}；来源：${md(sourceIdentityIds(interpretation.resolvedSources))}`);
    }
  }
  lines.push('', '### 争点—特征—内容—证据/反证映射', '');
  for (const issue of result.issues) {
    lines.push(`- ${md(issue.id)}：${md(issue.title)}；组合 ${md(issue.combinationId)}；解释 ${md(issue.constructionIds.join('、'))}`);
    lines.push('', '| 映射 | 特征 | 人工内容陈述 | 证据 | 反证 |', '| --- | --- | --- | --- | --- |');
    for (const mapping of issue.featureMappings) {
      lines.push(`| ${md(mapping.id)} | ${md(mapping.featureText ?? mapping.featureId)} | ${md(mapping.content)} | ${md(mapping.evidenceIds.join('、'))} | ${md(mapping.counterEvidenceIds.join('、'))} |`);
    }
    lines.push('');
  }
  lines.push('### 证据公开日期与可获得性', '');
  lines.push('| ID | 方向 | 决定性 | 公开日期 | 相对参考日期 | 可获得性 | 原因 | sourceId + locator + SHA-256 |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const item of result.evidence) {
    lines.push(`| ${md(item.id)} | ${item.side} | ${item.decisive ? '是' : '否'} | ${md(resolvedDateLabel(item.resolvedPublicationDate))} | ${item.relationToReferenceDate} | ${item.availability.status} | ${md(item.availability.reason)} | ${md(sourceIdentityIds(item.resolvedSources))} |`);
  }
  lines.push('', '### 人工无效理由与答复意见（非自动法律结论）', '');
  for (const ground of result.invalidityGrounds) lines.push(`- 理由 ${md(ground.id)} / ${ground.category} / 争点 ${md(ground.issueId)}：${md(ground.statement)}；来源 ${md(sourceIdentityIds(ground.resolvedSources))}`);
  for (const opinion of result.responseOpinions) lines.push(`- 意见 ${md(opinion.id)} / 争点 ${md(opinion.issueId)}：${md(opinion.text)}；来源 ${md(sourceIdentityIds(opinion.resolvedSources))}`);
  lines.push('', '### 修改方案与程序期限', '');
  for (const amendment of result.amendments) lines.push(`- 修改 ${md(amendment.id)} / 目标 ${md(amendment.claimId)} / 依据 ${md(amendment.basisClaimIds.join('、'))}：${md(amendment.amendedText)}；人工理由：${md(amendment.reason)}`);
  if (result.amendmentVersions.length) {
    lines.push('', '### 多版本完整权项修改—依据覆盖—答复影响重算', '');
    lines.push('每个候选版本均独立重建原/新依赖 DAG；有效性与采用状态仅表示材料结构及人工复核，不表示可专利性、有效性或侵权结论。', '');
    for (const version of result.amendmentVersions) {
      const adopted = result.currentReview.adoptedAmendmentVersionId === version.id;
      lines.push(`#### 版本 ${md(version.id)} / ${md(version.title)} / r${version.revision}`, '');
      lines.push(`- 结构 QA：${version.valid ? '未触发版本结构错误' : '失败关闭'}；代理师采用：${adopted ? '当前唯一采用' : '非当前唯一采用'}`);
      lines.push(`- 原 DAG 拓扑：${md(version.originalDag.topologicalOrder.join(' → '))}；候选 DAG 拓扑：${md(version.candidateDag.topologicalOrder.join(' → '))}`);
      lines.push(`- 依据覆盖：${version.basisCoverage.coveredChangeIds.length}/${version.basisCoverage.requiredChangeIds.length}；缺失：${md(version.basisCoverage.missingChangeIds.join('、'))}`, '');
      lines.push('| 权项集 | 权项 | 完整归类 | 对应权项 | 特征修改 |', '| --- | --- | --- | --- | --- |');
      for (const claim of version.claimClassifications) {
        lines.push(`| ${claim.claimSet} | ${md(claim.claimId)} / ${md(claim.claimNumber)} | ${claim.status} | ${md(claim.counterpartClaimId)} | ${md(claim.featureChangeIds.join('、'))} |`);
      }
      lines.push('', '| 特征修改 | 类型 | 原特征 | 候选特征 | 人工依据覆盖 | 依据 sourceId + locator + SHA-256 | 证据 | 反证 |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
      for (const change of version.featureChanges) {
        lines.push(`| ${md(change.id)} / ${md(change.claimId)} | ${change.change} | ${md(change.originalFeature?.text ?? change.originalElementId)} | ${md(change.candidateFeature?.text ?? change.candidateElementId)} | ${change.basisCoverage} | ${md(sourceIdentityIds(change.basis?.resolvedSources))} | ${md(change.evidenceIds.join('、'))} | ${md(change.counterEvidenceIds.join('、'))} |`);
      }
      for (const impact of version.responseImpacts) {
        lines.push('', `答复影响重算 ${md(impact.opinionId)} / r${impact.recalculationRevision}：特征修改 ${md(impact.featureChangeIds.join('、'))}；证据 ${md(impact.evidenceIds.join('、'))}；反证 ${md(impact.counterEvidenceIds.join('、'))}`, '');
        lines.push('| 意见 | 权项集 | 权项 | 权项变化 | 人工答复归类 | 人工理由 | 关联特征修改 |', '| --- | --- | --- | --- | --- | --- | --- |');
        for (const classification of impact.classifications) {
          lines.push(`| ${md(classification.opinionId)} | ${classification.claimSet} | ${md(classification.claimId)} / ${md(classification.claimNumber)} | ${md(classification.claimStatus)} | ${classification.disposition} | ${md(classification.rationale)} | ${md(classification.featureChangeIds.join('、'))} |`);
        }
      }
      lines.push('');
    }
  }
  for (const deadline of result.proceduralDeadlines) {
    lines.push(`- 期限 ${md(deadline.id)}：${md(deadline.title)}；${md(resolvedDateLabel(deadline.resolvedDueAt))}；${deadline.status}；答复关闭：${deadline.responseClosureStatus}；来源 ${md(sourceIdentityIds(deadline.resolvedSources))}`);
    const restoration = deadline.restoration;
    if (restoration) {
      const grantReview = result.qaIssues.find((issue) => issue.id === `procedure:${deadline.id}:restoration-granted`);
      lines.push(`  - 权利恢复：${restoration.outcome}；申请日 ${md(resolvedDateLabel(restoration.resolvedRequestedAt))}；人工申请截止 ${md(restoration.requestDueAt === undefined ? '未提供（不推定两个月）' : resolvedDateLabel(restoration.resolvedRequestDueAt))}；结果日 ${md(restoration.outcomeAt === undefined ? '未提供' : resolvedDateLabel(restoration.resolvedOutcomeAt))}；当前 granted 复核 ${md(grantReview?.status)}`);
      lines.push(`  - 恢复来源 ${md(sourceIdentityIds(restoration.resolvedSources))}；恢复回执 ${md(restoration.receiptReference)}；说明 ${md(restoration.note)}`);
    } else if (deadline.status === 'missed') {
      lines.push('  - 权利恢复：未记录申请；仅可形成带未决项的 draft，final 保留 RESTORATION_NOT_GRANTED 阻断。');
    }
  }
  if (result.proceduralDeadlines.some((deadline) => deadline.status === 'missed' || deadline.restoration)) {
    lines.push('恢复字段只记录人工提供的程序事实；granted 不将原 missed 期限改写为 completed，不关闭其他期限，也不推断官方受理或实体结果。');
  }
  lines.push('', '### 答复送达回执与后续通知（不推断官方结果）', '');
  lines.push(`- 当前 responseFingerprint：${result.responseFingerprint}；内容修订：r${result.currentReview.revision}；采用版本：${md(result.currentResponseDelivery.adoptedAmendmentVersionId ?? undefined)}`);
  lines.push(`- 当前送达状态：${result.currentResponseDelivery.status}；当前回执：${md(result.currentResponseDelivery.receiptId)}；历史回执仅保留，不自动给新答复作证。`);
  if (result.responseDeliveries.length) {
    lines.push('', '| 回执 | 内容修订 | generation | 采用版本 | 显式关闭期限 | 证据来源 | 当前答复匹配 |', '| --- | ---: | --- | --- | --- | --- | --- |');
    for (const receipt of result.responseDeliveries) {
      lines.push(`| ${md(receipt.id)} | ${receipt.contentRevision} | ${md(receipt.generationId)} | ${md(receipt.adoptedAmendmentVersionId ?? '无')} | ${md(receipt.closesDeadlineIds.join('、'))} | ${receipt.evidenceSource} | ${receipt.id === result.currentResponseDelivery.receiptId ? '是' : '否（历史）'} |`);
    }
  }
  if (result.subsequentNotices.length) {
    lines.push('', '| 后续通知 | 标题 | 内容修订 | 接收时间 | 登记时间 | 来源 |', '| --- | --- | ---: | --- | --- | --- |');
    for (const notice of result.subsequentNotices) {
      lines.push(`| ${md(notice.id)} | ${md(notice.title)} | ${notice.contentRevision} | ${md(notice.receivedAt)} | ${md(notice.registeredAt)} | ${md(sourceIdentityIds(notice.resolvedSources))} |`);
    }
  }
  lines.push('', '本地 publish.artifacts 只证明本地发布，不证明专利局送达；不推断官方受理、可专利性、有效性、侵权或程序结果，本包不对外提交。', '');
  lines.push('', '### 当前人工 adopt / not-adopt 决定', '');
  lines.push('| 复核项 | 类型 | 状态 | 内容修订 | fingerprint | 复核人 | 理由 |', '| --- | --- | --- | ---: | --- | --- | --- |');
  for (const item of result.reviewItems) {
    lines.push(`| ${md(item.id)} | ${item.subjectType} | ${item.status} | ${item.revision} | ${md(item.fingerprint)} | ${md(item.decision?.reviewer)} | ${md(item.decision?.reason)} |`);
  }
  lines.push('', `历史决定数：${result.decisionHistory.length}；历史决定不会因 revise 自动批准新 revision/fingerprint。`, '');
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
  if (result.procedure) renderProcedure(lines, result.procedure);
}

type TrademarkImageField = 'uri' | 'mimeType' | 'dimensions' | 'byteLength' | 'sha256' | 'source';

function imageMetadataValue(image: TrademarkImageMetadata | undefined, field: TrademarkImageField): string {
  if (!image) return field === 'uri' ? '未提供' : '—';
  if (field === 'dimensions') return `${image.width} × ${image.height}`;
  if (field === 'source') return md(image.source.id);
  return md(image[field]);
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
  lines.push(`- 文字相同性：${result.text.status}`);
  if (result.left.text?.trim() && result.right.text?.trim()) {
    const metrics = computeTrademarkTextMetrics(result.left.text, result.right.text);
    lines.push(`- 确定性字面度量（仅供参考，不替代混淆判断）：Levenshtein 编辑距离 ${metrics.levenshteinDistance}，归一化相似度 ${metrics.normalizedSimilarity}，最长公共子串「${md(metrics.longestCommonSubstring)}」，字符集 Jaccard ${metrics.jaccardCharSimilarity}`);
  }
  lines.push('');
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
  // Keep both signs in one compact comparison table. The former eight-column rows wrapped
  // long URIs and hashes into tall cells, isolating the host-appended right image on a page.
  lines.push('| 元数据 | 左图样 | 右图样 |', '| --- | --- | --- |');
  const imageMetadataRows: readonly [string, TrademarkImageField][] = [
    ['URI', 'uri'],
    ['MIME', 'mimeType'],
    ['宽 × 高', 'dimensions'],
    ['字节数', 'byteLength'],
    ['SHA-256', 'sha256'],
    ['来源', 'source'],
  ];
  for (const [label, field] of imageMetadataRows) {
    lines.push(`| ${label} | ${imageMetadataValue(result.left.image, field)} | ${imageMetadataValue(result.right.image, field)} |`);
  }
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

/**
 * Keep the work-product block between source-quality and source-list content. Appending it as
 * the terminal block lets DOCX paginate it onto an otherwise empty page; this order guarantees
 * that a break on either side leaves the block with source context in both DOCX and PDF.
 */
export function insertIpReviewWorkProductMark(markdown: string, workProductMark: string): string {
  const heading = `\n${SOURCE_LIST_HEADING}\n`;
  const index = markdown.indexOf(heading);
  if (index < 0 || index !== markdown.lastIndexOf(heading)) {
    throw new Error('报告必须且只能包含一个来源清单章节，无法放置成果标记');
  }
  const before = markdown.slice(0, index).replace(/\n+$/g, '');
  const after = markdown.slice(index + 1);
  return `${before}\n\n${workProductMark.trim()}\n\n${after}`;
}

export const renderIpCnMarkdown = renderIpReviewMarkdown;
export const generateIpReviewReport = renderIpReviewMarkdown;
