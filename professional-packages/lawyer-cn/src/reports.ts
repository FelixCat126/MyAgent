import { lossToMarkdown, selectLossScenario } from './legalPro/calculation';
import { pleadingSourceTable } from './legalPleading/data';
import type { LegalIntakeResult } from './legalIntake/types';

export function matterMarkdown(result: LegalIntakeResult): string {
  const { matter, pleading } = result;
  const lines = [
    `# ${matter.title}`, '',
    '## 材料与来源',
    ...matter.sources.map((source) => `- ${source.name}：${source.kind}；SHA-256 ${source.sha256}；${source.warnings.join('；') || '已保留来源'}`),
    '', '## 能证明什么',
    ...matter.facts.map((fact) => `- ${fact.text}（${fact.sourceRefs.map((ref) => `${ref.path} ${ref.locator}`).join('；')}）`),
    '', '## 不能证明什么及复核边界',
    ...matter.warnings.map((warning) => `- ${warning}`),
    '- 合同、票据和网页内容不自动等同于法院已查明事实。',
    '', '## 矛盾与缺口',
    ...matter.contradictions.map((item) => `- [${item.severity}] ${item.message}`),
    ...matter.missingItems.map((item) => `- ${item}`),
    '', '## 起诉状字段来源',
    pleadingSourceTable(pleading),
    '', '## 导出前 QA',
    ...pleading.issues.map((issue) => `- [${issue.severity}] ${issue.message}`),
  ];
  if (matter.loss) lines.push('', lossToMarkdown(matter.loss));
  return lines.join('\n');
}

export function calculationMarkdown(result: LegalIntakeResult): string {
  if (result.matter.loss) {
    const { loss, lossClaim } = result.matter;
    const selected = selectLossScenario(loss, lossClaim?.scenarioId);
    const lines = [
      '# 诉讼请求计算明细', '',
      `> 当前用于起诉状、开庭金额计划和交付的情景：${selected?.name ?? '待确认'}；用户主张及材料支持暂计 ${selected?.total ?? '待确认'} ${loss.currency}。不代表法院支持金额，不表示已向法院或第三方递交。`,
      ...(lossClaim ? ['', `> 选择理由：${lossClaim.reason}`] : []),
      '', `| 情景 | 项目 | 公式 | 金额（${loss.currency}） | 当前采用 |`, '| --- | --- | --- | ---: | --- |',
    ];
    for (const scenario of loss.scenarios) {
      const current = scenario.id === selected?.id ? '是' : '否';
      for (const line of scenario.lines) lines.push(`| ${scenario.name} | ${line.label} | ${line.formula} | ${line.amount} | ${current} |`);
      lines.push(`| ${scenario.name} | 合计 | — | ${scenario.total} | ${current} |`);
    }
    if (loss.warnings.length) lines.push('', '## 复核事项', ...loss.warnings.map((warning) => `- ${warning}`));
    return lines.join('\n');
  }
  return ['# 诉讼请求计算明细', '', '当前没有能够自动计算的确定损失项目。', '', '| 项目 | 金额 | 状态 |', '| --- | --- | --- |', '| 诉讼请求金额 | 【待确认】 | 需要补充实际损失、支付及责任关联证据 |'].join('\n');
}

export function missingItemsMarkdown(result: LegalIntakeResult): string {
  const { matter, pleading } = result;
  return ['# 缺失与待确认事项', '', ...matter.missingItems.map((item) => `- ${item}`), '', '## 矛盾', ...matter.contradictions.map((item) => `- [${item.severity}] ${item.message}`), '', '## 起诉状 QA', ...pleading.issues.map((issue) => `- [${issue.severity}] ${issue.message}`)].join('\n');
}
