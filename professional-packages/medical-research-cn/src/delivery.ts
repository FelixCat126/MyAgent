import type { MedicalResearchResult } from './types';

export function buildMedicalMarkdownReport(result: MedicalResearchResult, mode: 'draft' | 'final'): string {
  const lines: string[] = [
    `# ${result.studyTitle}（${mode === 'final' ? '正式研究归档稿' : '研究草稿'}）`,
    '',
    `> **声明**：${result.disclaimer}`,
    '',
    `- **请求 ID**：${result.requestId}`,
    `- **修订版本**：R${result.revision}`,
    `- **研究问题**：${result.researchQuestion || '未指定'}`,
    `- **结果指纹**：\`${result.resultFingerprint}\``,
    '',
  ];

  if (result.cohortSummaries.length > 0) {
    lines.push('## 一、队列基线特征汇总', '');
    lines.push('| 变量 | 单位 | 试验组 N | 试验组均值±SD | 试验组中位数(IQR) | 对照组 N | 对照组均值±SD | 对照组中位数(IQR) | SMD |');
    lines.push('|------|------|----------|----------------|-------------------|----------|----------------|-------------------|-----|');
    for (const row of result.cohortSummaries) {
      lines.push(`| ${row.name} | ${row.unit || '-'} | ${row.treatmentN} | ${row.treatmentMean}±${row.treatmentSd} | ${row.treatmentMedian}(${row.treatmentIqr}) | ${row.controlN} | ${row.controlMean}±${row.controlSd} | ${row.controlMedian}(${row.controlIqr}) | ${row.standardizedMeanDifference ?? '-'} |`);
    }
    lines.push('');
  }

  if (result.binaryOutcomes.length > 0) {
    lines.push('## 二、二分类结局与临床效应量', '');
    lines.push('| 结局指标 | 试验组风险 | 对照组风险 | RR (95% CI) | OR (95% CI) | 风险差 RD | NNT |');
    lines.push('|----------|------------|------------|-------------|-------------|-----------|-----|');
    for (const row of result.binaryOutcomes) {
      const rr = row.riskRatio !== null ? `${row.riskRatio} (${row.riskRatioCi95?.[0] ?? '-'}~${row.riskRatioCi95?.[1] ?? '-'})` : '-';
      const or = row.oddsRatio !== null ? `${row.oddsRatio} (${row.oddsRatioCi95?.[0] ?? '-'}~${row.oddsRatioCi95?.[1] ?? '-'})` : '-';
      lines.push(`| ${row.outcomeName} | ${row.treatmentRisk} | ${row.controlRisk} | ${rr} | ${or} | ${row.riskDifference} | ${row.nnt ?? '-'} |`);
    }
    lines.push('');
  }

  if (result.evidenceAppraisals.length > 0) {
    lines.push('## 三、文献证据 GRADE 分级摘要', '');
    lines.push('| 研究 ID | 研究设计 | 样本量 | 偏倚风险 | GRADE 证据等级 | 备注 |');
    lines.push('|---------|----------|--------|----------|----------------|------|');
    for (const row of result.evidenceAppraisals) {
      lines.push(`| ${row.studyId} | ${row.design} | ${row.sampleSize} | ${row.riskOfBias} | ${row.gradeCertainty} | ${row.notes || '-'} |`);
    }
    lines.push('');
  }

  if (result.metaAnalyses.length > 0) {
    lines.push('## 四、Meta 分析合并结果（固定效应 & 随机效应）', '');
    for (const meta of result.metaAnalyses) {
      lines.push(`### ${meta.analysisName}（${meta.effectMeasure}，纳入 ${meta.studyCount} 项研究）`, '');
      lines.push(`- **固定效应合并值**：${meta.fixedEffect.pooled}（95% CI: ${meta.fixedEffect.ci95[0]}~${meta.fixedEffect.ci95[1]}，Z=${meta.fixedEffect.z}，p=${meta.fixedEffect.pValue}）`);
      lines.push(`- **随机效应合并值（DerSimonian-Laird）**：${meta.randomEffect.pooled}（95% CI: ${meta.randomEffect.ci95[0]}~${meta.randomEffect.ci95[1]}，Z=${meta.randomEffect.z}，p=${meta.randomEffect.pValue}）`);
      lines.push(`- **异质性检验**：Q=${meta.heterogeneity.q}（df=${meta.heterogeneity.df}），I²=${meta.heterogeneity.i2Percent}%，τ²=${meta.heterogeneity.tau2}`, '');
      lines.push('| 研究 ID | 效应量 | 95% CI | 固定权重(%) | 随机权重(%) | 连续性校正 |');
      lines.push('|---------|--------|--------|-------------|-------------|------------|');
      for (const s of meta.studies) {
        lines.push(`| ${s.studyId} | ${s.effect} | ${s.ci95[0]}~${s.ci95[1]} | ${s.fixedWeightPct} | ${s.randomWeightPct} | ${s.continuityCorrected ? '是(+0.5)' : '否'} |`);
      }
      lines.push('');
    }
  }

  if (result.diagnosticTests.length > 0) {
    lines.push('## 五、诊断试验准确性评价', '');
    lines.push('| 检测名称 | 灵敏度 (95% CI) | 特异度 (95% CI) | PPV | NPV | Youden J | LR+ | LR- | DOR |');
    lines.push('|----------|-----------------|-----------------|-----|-----|----------|-----|-----|-----|');
    for (const d of result.diagnosticTests) {
      lines.push(`| ${d.testName} | ${d.sensitivity} (${d.sensitivityCi95[0]}~${d.sensitivityCi95[1]}) | ${d.specificity} (${d.specificityCi95[0]}~${d.specificityCi95[1]}) | ${d.ppv ?? '-'} | ${d.npv ?? '-'} | ${d.youdenIndex} | ${d.positiveLikelihoodRatio ?? '-'} | ${d.negativeLikelihoodRatio ?? '-'} | ${d.diagnosticOddsRatio ?? '-'} |`);
    }
    lines.push('');
  }

  if (result.sampleSizePlans.length > 0) {
    lines.push('## 六、临床试验样本量估算', '');
    lines.push('| 设计类型 | α | 效能(1-β) | 脱落率 | 理论总样本量 | 脱落校正后总样本量（试验/对照） |');
    lines.push('|----------|---|-----------|--------|--------------|---------------------------------|');
    for (const s of result.sampleSizePlans) {
      lines.push(`| ${s.design} | ${s.alpha} | ${s.power} | ${s.dropoutRate} | ${s.totalN} | ${s.adjustedTotalN} (${s.adjustedTreatmentN}/${s.adjustedControlN}) |`);
    }
    lines.push('');
  }

  if (result.paperAnalyses.length > 0) {
    lines.push('## 七、医学论文深度解读（理论点、研究聚焦点与方法学偏倚）', '');
    for (const p of result.paperAnalyses) {
      lines.push(`### ${p.title}`, '');
      lines.push(`- **研究设计**：${p.detectedDesign}`);
      lines.push(`- **RoB2 / NOS 偏倚风险信号**：随机化=${p.biasRiskProfile.randomization}，盲法=${p.biasRiskProfile.blinding}，失访/ITT=${p.biasRiskProfile.attritionAndItt}，混杂控制=${p.biasRiskProfile.confoundingControl}`);
      if (p.biasRiskProfile.sampleSizeMentions.length > 0) {
        lines.push(`- **样本量提及**：${p.biasRiskProfile.sampleSizeMentions.join('；')}`);
      }
      if (p.biasRiskProfile.followUpMentions.length > 0) {
        lines.push(`- **随访周期提及**：${p.biasRiskProfile.followUpMentions.join('；')}`);
      }
      lines.push(`- **质量核查**：${p.criticalAppraisalChecklist.join('；')}`);
      const chain = p.theoreticalLogicChain;
      if (
        chain.backgroundGap.length > 0
        || chain.coreHypothesis.length > 0
        || chain.mechanismAndTargets.length > 0
        || chain.evidenceVerification.length > 0
        || chain.clinicalTranslation.length > 0
      ) {
        lines.push('', '#### 理论逻辑链（背景缺口 → 核心假说 → 机制靶点 → 证据验证 → 临床转化）');
        if (chain.backgroundGap.length > 0) lines.push(`- **研究背景与知识缺口**：${chain.backgroundGap.join(' ')}`);
        if (chain.coreHypothesis.length > 0) lines.push(`- **核心理论假说**：${chain.coreHypothesis.join(' ')}`);
        if (chain.mechanismAndTargets.length > 0) lines.push(`- **分子机制与靶点通路**：${chain.mechanismAndTargets.join(' ')}`);
        if (chain.evidenceVerification.length > 0) lines.push(`- **关键证据验证**：${chain.evidenceVerification.join(' ')}`);
        if (chain.clinicalTranslation.length > 0) lines.push(`- **临床转化意义**：${chain.clinicalTranslation.join(' ')}`);
      }
      if (p.theoreticalPoints.length > 0) {
        lines.push('', '#### 核心理论点（假说 / 机制 / 靶点通路）');
        for (const tp of p.theoreticalPoints) lines.push(`- [${tp.category} · ${tp.section}] ${tp.excerpt}`);
      }
      if (p.researchFocusPoints.length > 0) {
        lines.push('', '#### 研究聚焦点（核心问题 / 终点 / 统计发现 / 创新与局限）');
        for (const fp of p.researchFocusPoints) lines.push(`- [${fp.category} · ${fp.section}] ${fp.excerpt}`);
      }
      if (p.statisticalInsights.length > 0) {
        lines.push('', '#### 关键效应量与 95% CI 解读');
        for (const si of p.statisticalInsights) {
          lines.push(`- \`${si.raw}\` → ${si.directionHint}`);
        }
      }
      if (p.extractedStatistics.length > 0) {
        lines.push('', `- **抽取关键统计量**：${p.extractedStatistics.join('；')}`);
      }
      lines.push('');
    }
  }

  if (result.datasetAnalyses.length > 0) {
    lines.push('## 八、医学数据集解析报告', '');
    for (const ds of result.datasetAnalyses) {
      lines.push(ds.table1Markdown);
      if (ds.dataQualityWarnings.length > 0) {
        lines.push('**数据质量提示**：');
        for (const w of ds.dataQualityWarnings) lines.push(`- ${w}`);
        lines.push('');
      }
    }
  }

  if (result.survivalAnalyses.length > 0) {
    lines.push('## 九、Kaplan-Meier 生存分析与 Log-Rank 检验', '');
    for (const s of result.survivalAnalyses) lines.push(s.summaryMarkdown, '');
  }

  if (result.rocAnalyses.length > 0) {
    lines.push('## 十、诊断模型 ROC / AUC 与决策曲线净获益（DCA）', '');
    for (const r of result.rocAnalyses) lines.push(r.summaryMarkdown, '');
  }

  if (result.logisticModels.length > 0 || result.subgroupInteractions.length > 0) {
    lines.push('## 十一、多因素 Logistic 回归与亚组交互作用检验', '');
    for (const l of result.logisticModels) lines.push(l.summaryMarkdown, '');
    for (const sg of result.subgroupInteractions) lines.push(sg.summaryMarkdown, '');
  }

  if (result.metaDiagnostics.length > 0) {
    lines.push('## 十二、Meta 分析敏感性（留一法）与 Egger 发表偏倚诊断', '');
    for (const md of result.metaDiagnostics) lines.push(md.summaryMarkdown, '');
  }

  if (result.multiPaperSynthesis) {
    lines.push('## 十三、多文献跨研究理论综合与 CONSORT/STROBE 规范评价', '', result.multiPaperSynthesis.synthesisMarkdown, '');
  }

  return lines.join('\n');
}

export function prepareMedicalDelivery(result: MedicalResearchResult, generationId: string, mode: 'draft' | 'final') {
  const markdown = buildMedicalMarkdownReport(result, mode);
  const baseName = `medical-research-r${result.revision}-${mode}`;
  return {
    generationId,
    mode,
    document: {
      fileName: `${baseName}.docx`,
      title: result.studyTitle,
      markdown,
    },
    pdf: {
      fileName: `${baseName}.pdf`,
      title: result.studyTitle,
      markdown,
    },
    workbook: {
      fileName: `${baseName}.xlsx`,
      sheets: [
        {
          name: '基线特征',
          headers: ['变量', '单位', '试验组N', '试验组均值', '试验组SD', '对照组N', '对照组均值', '对照组SD', 'SMD'],
          rows: result.cohortSummaries.map((c) => [
            c.name, c.unit, String(c.treatmentN), String(c.treatmentMean), String(c.treatmentSd),
            String(c.controlN), String(c.controlMean), String(c.controlSd), String(c.standardizedMeanDifference ?? ''),
          ]),
        },
        {
          name: '二分类效应量',
          headers: ['结局指标', '试验组风险', '对照组风险', 'RR', 'OR', '风险差RD', 'NNT'],
          rows: result.binaryOutcomes.map((b) => [
            b.outcomeName, String(b.treatmentRisk), String(b.controlRisk),
            String(b.riskRatio ?? ''), String(b.oddsRatio ?? ''), String(b.riskDifference), String(b.nnt ?? ''),
          ]),
        },
      ],
    },
    archive: {
      fileName: `${baseName}.zip`,
    },
  };
}
