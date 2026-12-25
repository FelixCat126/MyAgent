import React from 'react';
import { FiCheckCircle, FiShield, FiXCircle } from 'react-icons/fi';

interface ComparisonPreset {
  rulePackBadge: string;
  samplePrompt: string;
  genericRisk: string;
  packGuarantee: string;
  keyOutputs: string[];
}

const COMPARISONS: Record<string, ComparisonPreset> = {
  'finance-cn': {
    rulePackBadge: 'CN-TAX-POLICY-2026 v2026.1',
    samplePrompt: '营收 1,000 万、业务招待费 10 万、研发费用 20 万，按小微企业算汇算清缴并填报电子税务局栏次。',
    genericRisk: '容易漏掉 60% 与 5‰ 孰低限额、混淆小微 5% 与研发加计扣除、写错 A105050/A107012 申报栏次，浮点心算易产生尾差。',
    packGuarantee: 'Decimal 十进制精确计算调增 50,000.00 / 应纳 42,500.00，主动排查年终奖断崖与金税四期红线，并直接映射电子税务局标准栏次与合并抵销底稿。',
    keyOutputs: ['CIT/VAT/IIT + ETR/NOL', 'A100000–A107040 + XLSX', '合并抵销 + 差异桥 + Benford'],
  },
  'ip-cn': {
    rulePackBadge: 'CN-IP-STANDARDS-2026 v2026.1',
    samplePrompt: '结合检索到的对比文献，对权利要求 1 做新颖性逐特征对比并检查 FTO 是否构成等同侵权。',
    genericRisk: '常见幻觉：给外观设计胡乱起草权利要求、忽视捐献原则/禁止反悔原则、缺乏真实文献特征对照表与专利法第 33 条超范围拦截。',
    packGuarantee: '对接 OpenAlex/Europe PMC 真实文献构建逐特征 Claim Chart、自动阻却捐献原则等同侵权、拦截 OA 修改超范围，并给出尼斯分类 12 版跨类防御矩阵。',
    keyOutputs: ['7 类申请 + PCT 全球期限', 'Claim Chart + 范围量化', '依赖树 SVG + 尼斯防御'],
  },
  'lawyer-cn': {
    rulePackBadge: 'CN-LEGAL-STANDARDS-2026 v2026.1',
    samplePrompt: '50 万买卖合同纠纷并存主协议+补充协议，按乙方立场审查红线、算诉讼费与保全费。',
    genericRisk: '常把“或裁或审”漏判为有效、漏检主辅协议管辖/责任上限冲突、把 5,000 元保全费封顶或 130% 违约金红线算错。',
    packGuarantee: '双立场（甲/乙方）Playbook 给出可粘贴红线替换条款、多合同冲突矩阵自动定位矛盾维度，并按法定阶梯公式精确算出受理费 8,800 与封顶保全费。',
    keyOutputs: ['双立场 Playbook + Word真修订', '废止旧法扫描 + 冲突矩阵', '执行瀑布 + 举证断点矩阵'],
  },
  'medical-research-cn': {
    rulePackBadge: 'MEDICAL-REPORTING-CHECKLISTS-2026 v2026.1',
    samplePrompt: '检索真实 PubMed 文献并评估 2/50 vs 9/50 的疗效显著性，顺便核查 CONSORT 规范与森林图。',
    genericRisk: '常凭印象编造 PMID/p 值、误把脆弱阳性当稳健结论、忽略多因素 Logistic EPV < 10 过拟合风险，且无法产出准确矢量图。',
    packGuarantee: '直连 PubMed/Europe PMC/ClinicalTrials 抓取真实文献，精确算出 Fisher p=0.0511（不显著!）与 Walsh 脆性指数、EPV 过拟合预警、五大规范加权评分与纯矢量 SVG 图。',
    keyOutputs: ['6 源文献抓取 + PMID 核真', 'Cox/PSM/E-value/DEFF/FDR', '森林/漏斗/KM/ROC SVG'],
  },
};

export const PackValueComparison: React.FC<{ packId: string }> = ({ packId }) => {
  const preset = COMPARISONS[packId];
  if (!preset) return null;
  return (
    <details className="rounded-lg border border-emerald-200/70 bg-emerald-50/40 p-2.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/20" data-testid={`pack-value-comparison-${packId}`}>
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-medium text-emerald-800 dark:text-emerald-300">
        <span className="inline-flex items-center gap-1.5"><FiShield />普通对话 vs 确定性职业包核验对比</span>
        <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] text-emerald-700 ring-1 ring-emerald-200 dark:bg-slate-900 dark:text-emerald-300 dark:ring-emerald-800">{preset.rulePackBadge}</span>
      </summary>
      <div className="mt-2.5 space-y-2">
        <p className="text-[11px] text-stone-600 dark:text-slate-300"><strong className="text-stone-700 dark:text-slate-200">示例场景：</strong>{preset.samplePrompt}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-md border border-rose-200/80 bg-white p-2 dark:border-rose-900/50 dark:bg-slate-900/70">
            <p className="flex items-center gap-1 text-[11px] font-medium text-rose-700 dark:text-rose-300"><FiXCircle />未挂载（纯通用大模型）</p>
            <p className="mt-1 text-[11px] leading-relaxed text-stone-600 dark:text-slate-400">{preset.genericRisk}</p>
          </div>
          <div className="rounded-md border border-emerald-200/80 bg-white p-2 dark:border-emerald-900/50 dark:bg-slate-900/70">
            <p className="flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"><FiCheckCircle />已挂载（QuickJS 签名引擎）</p>
            <p className="mt-1 text-[11px] leading-relaxed text-stone-600 dark:text-slate-300">{preset.packGuarantee}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {preset.keyOutputs.map((tag) => (
            <span key={tag} className="rounded bg-emerald-100/80 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">{tag}</span>
          ))}
        </div>
      </div>
    </details>
  );
};
