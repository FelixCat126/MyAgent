export interface CrossPackSynergyPlan {
  id: string;
  title: string;
  triggerDescription: string;
  steps: Array<{
    packId: 'finance-cn' | 'ip-cn' | 'lawyer-cn' | 'medical-research-cn';
    executionId: string;
    role: string;
  }>;
  deliverableSummary: string;
}

const SYNERGY_PLAYBOOKS: ReadonlyArray<{
  match: RegExp;
  plan: CrossPackSynergyPlan;
}> = [
  {
    match: /(委托开发|委托研发|联合研发|技术开发).*(合同|协议|税收|研发|加计|专利|FTO|归属)/i,
    plan: {
      id: 'rd-deal-tri-pack',
      title: '委托研发合同「法务 + 知产 + 财税」三包联审',
      triggerDescription: '同时命中研发合同、知识产权归属/布局与研发费用财税口径。',
      steps: [
        { packId: 'lawyer-cn', executionId: 'pro.contract-playbook-matrix', role: '核查《民法典》第859条 IP 归属、背景IP与或裁或审红线并产出 Word 真修订稿' },
        { packId: 'ip-cn', executionId: 'ip-cn-defense-matrix', role: '规划核心发明/实用新型双报与商标尼斯跨类防御矩阵' },
        { packId: 'finance-cn', executionId: 'finance-tax-cit-adjustment', role: '测算符合条件研发费用 100% 加计扣除及纳税调减影响' },
      ],
      deliverableSummary: '统一输出《委托研发交易综合风险与交付台账》（含 Word 原生修订合同 + IP 防御矩阵 + 税务调减底稿）。',
    },
  },
  {
    match: /(临床试验|临床研究|药物|医疗器械|biotech).*(专利|FTO|研发费用|预算|转化|合同)/i,
    plan: {
      id: 'clinical-translation-tri-pack',
      title: '临床研究转化「医学循证 + 知产 FTO + 财税」三包联审',
      triggerDescription: '同时命中医学证据/统计评价、专利侵权风险与研发预算财税。',
      steps: [
        { packId: 'medical-research-cn', executionId: 'medical-quick-analyze', role: '完成效应量、Fisher/脆性指数、Cox/PSM 或报告规范评分与矢量图' },
        { packId: 'ip-cn', executionId: 'ip-cn-prior-art-chart', role: '检索真实文献并建立逐特征 Claim Chart 与 FTO 规避建议' },
        { packId: 'finance-cn', executionId: 'finance-cfo-advisory', role: '评估管线项目 NPV/IRR 投资回报与资金回收期' },
      ],
      deliverableSummary: '统一输出《临床项目立项与转化尽调包》（循证统计图 + 现有技术对照表 + 财务可行性测算）。',
    },
  },
  {
    match: /(并购|收购|M&A|重组|合资).*(合同|合并|估值|抵销|商标|专利)/i,
    plan: {
      id: 'ma-due-diligence-tri-pack',
      title: '并购重组尽调「财税合并 + 法律冲突 + 知产」三包联审',
      triggerDescription: '同时命中多协议冲突、集团合并抵销或估值与知产组合体检。',
      steps: [
        { packId: 'finance-cn', executionId: 'finance-consolidation', role: '执行多主体集团合并、内部交易/未实现毛利抵销与少数股东权益测算' },
        { packId: 'lawyer-cn', executionId: 'pro.multi-contract-conflicts', role: '扫描交易主协议/补充协议/对赌协议间准据法、管辖与责任上限冲突' },
        { packId: 'ip-cn', executionId: 'ip-cn-portfolio-strategy', role: '评估标的知产护城河与核心/防御商标缺口' },
      ],
      deliverableSummary: '统一输出《并购交割前综合红旗清单》（合并试算平衡表 + 多合同冲突矩阵 + IP 缺口体检）。',
    },
  },
];

export function detectCrossPackSynergy(
  query: string,
  mountedPackIds: readonly string[],
): CrossPackSynergyPlan | null {
  const text = String(query ?? '').trim();
  if (!text) return null;
  const mounted = new Set(mountedPackIds);
  for (const { match, plan } of SYNERGY_PLAYBOOKS) {
    if (!match.test(text)) continue;
    const runnableSteps = plan.steps.filter((s) => mounted.has(s.packId));
    if (runnableSteps.length >= 2) {
      return { ...plan, steps: runnableSteps };
    }
  }
  return null;
}

export function formatCrossPackSynergyDirective(plan: CrossPackSynergyPlan): string {
  return [
    `【跨职业包协同剧本已激活：${plan.title}】`,
    plan.triggerDescription,
    '请按以下顺序调用 `professional_pack_run` 并在最终报告中汇总为统一台账：',
    ...plan.steps.map((s, idx) => `${idx + 1}. \`${s.packId}\` → \`${s.executionId}\`：${s.role}`),
    `目标交付：${plan.deliverableSummary}`,
  ].join('\n');
}

export interface CrossPackDagStepResult {
  packId: CrossPackSynergyPlan['steps'][number]['packId'];
  executionId: string;
  role: string;
  ok: boolean;
  outputText?: string;
  error?: string;
  durationMs: number;
}

export interface CrossPackDagResult {
  planId: string;
  title: string;
  completedCount: number;
  failedCount: number;
  steps: CrossPackDagStepResult[];
  summaryMarkdown: string;
}

/**
 * Deterministic host-level DAG executor for multi-pack synergy playbooks.
 * Runs steps sequentially with full error isolation, cancellation checking,
 * and structured anchor handoff (`previousResults`) so partial value is preserved
 * even when one downstream pack fails.
 */
export async function executeCrossPackSynergyDag(
  plan: CrossPackSynergyPlan,
  opts: {
    inputsByStep: Partial<Record<string, Record<string, unknown>>>;
    runStep: (step: {
      packId: string;
      executionId: string;
      input: Record<string, unknown>;
      previousResults: CrossPackDagStepResult[];
    }) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
    shouldCancel?: () => boolean;
  },
): Promise<CrossPackDagResult> {
  const steps: CrossPackDagStepResult[] = [];
  for (const step of plan.steps) {
    if (opts.shouldCancel?.()) break;
    const t0 = Date.now();
    const baseInput = opts.inputsByStep[`${step.packId}:${step.executionId}`]
      ?? opts.inputsByStep[step.packId]
      ?? {};
    try {
      const res = await opts.runStep({
        packId: step.packId,
        executionId: step.executionId,
        input: baseInput,
        previousResults: [...steps],
      });
      if (res.ok) {
        steps.push({ packId: step.packId, executionId: step.executionId, role: step.role, ok: true, outputText: res.text, durationMs: Date.now() - t0 });
      } else {
        steps.push({ packId: step.packId, executionId: step.executionId, role: step.role, ok: false, error: res.error, durationMs: Date.now() - t0 });
      }
    } catch (error) {
      steps.push({
        packId: step.packId,
        executionId: step.executionId,
        role: step.role,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - t0,
      });
    }
  }
  const completedCount = steps.filter((s) => s.ok).length;
  const failedCount = steps.length - completedCount;
  const summaryMarkdown = [
    `## 跨职业包协同台账：${plan.title}`,
    `- 执行结果：**${completedCount}/${steps.length} 成功**${failedCount ? `，${failedCount} 项降级/失败` : ''}`,
    '',
    '| 步骤 | 职业包 | 入口 | 状态 | 耗时(ms) | 摘要/错误 |',
    '|------|--------|------|------|---------:|-----------|',
    ...steps.map((s, idx) => `| ${idx + 1} | ${s.packId} | ${s.executionId} | ${s.ok ? '成功' : '失败'} | ${s.durationMs} | ${(s.ok ? (s.outputText ?? '').slice(0, 80) : (s.error ?? '')).replace(/[\r\n|]+/g, ' ')} |`),
    '',
    `> 目标交付：${plan.deliverableSummary}`,
  ].join('\n');
  return { planId: plan.id, title: plan.title, completedCount, failedCount, steps, summaryMarkdown };
}
