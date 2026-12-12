import React, { useState } from 'react';
import { FiBookOpen, FiCheckSquare, FiDownload, FiFileText, FiPlay, FiShield } from 'react-icons/fi';
import { LEGAL_PRO_DEMO_EVIDENCE, LEGAL_PRO_DEMO_ISSUES, analysisToMarkdown } from './analysis';
import { LEGAL_PRO_DEMO_DEADLINE, LEGAL_PRO_DEMO_LOSS, lossToMarkdown } from './calculation';
import { CONTRACT_PLAYBOOKS, LEGAL_AUTHORITIES } from './research';
import type { CaseAnalysis, DeadlineResult, DraftInput, LegalAuthority, LegalDocumentKind, LossResult, PlaybookAssessment, SemanticDiffResult } from './types';

const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const buttonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700 disabled:opacity-45';

const DEMO_DIFF: SemanticDiffResult = {
  leftPath: 'matters/设备采购/旧合同.docx', rightPath: 'matters/设备采购/新合同.docx',
  clauses: [], changes: [
    { id: 'change-quality', category: 'responsibility', changeType: 'modified', field: '质量异议与验收', left: { value: '买方应在3日内提出质量异议', anchor: { side: 'left', path: 'matters/设备采购/旧合同.docx', line: 12, excerpt: '买方应在3日内提出质量异议' } }, right: { value: '买方应在15日内提出质量异议', anchor: { side: 'right', path: 'matters/设备采购/新合同.docx', line: 14, excerpt: '买方应在15日内提出质量异议' } } },
    { id: 'change-price', category: 'amount', changeType: 'modified', field: '付款与质保金', left: { value: '质保金10000元', anchor: { side: 'left', path: 'matters/设备采购/旧合同.docx', line: 18, excerpt: '质保金10000元' } }, right: { value: '质保金20000元', anchor: { side: 'right', path: 'matters/设备采购/新合同.docx', line: 20, excerpt: '质保金20000元' } }, normalizedLeft: '10000', normalizedRight: '20000', currencyLeft: 'CNY', currencyRight: 'CNY' },
  ],
  tables: [], files: [], issues: [], warnings: [], incomplete: false,
  summary: { clausesAdded: 0, clausesDeleted: 0, clausesModified: 2, semanticChanges: 2, tableCellChanges: 0, fileChanges: 0, errors: 0, reviews: 0, warnings: 0 },
  disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。',
};

const KIND_OPTIONS: Array<{ id: LegalDocumentKind; label: string }> = [
  { id: 'civil-complaint', label: '民事起诉状' },
  { id: 'defense', label: '民事答辩状' },
  { id: 'agency-statement', label: '代理词' },
  { id: 'evidence-list', label: '证据清单' },
  { id: 'cross-examination', label: '质证意见' },
  { id: 'preservation', label: '证据保全申请书' },
  { id: 'investigation', label: '调查取证申请书' },
  { id: 'memo', label: '律师诉前工作底稿' },
];

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export const LegalProWorkspace: React.FC<{ active: boolean }> = ({ active }) => {
  const [tab, setTab] = useState<'analysis' | 'research' | 'calculation' | 'drafting'>('analysis');
  const [analysisInput, setAnalysisInput] = useState(() => pretty({ issues: LEGAL_PRO_DEMO_ISSUES, evidence: LEGAL_PRO_DEMO_EVIDENCE }));
  const [analysis, setAnalysis] = useState<CaseAnalysis | null>(null);
  const [lossInput, setLossInput] = useState(() => pretty(LEGAL_PRO_DEMO_LOSS));
  const [loss, setLoss] = useState<LossResult | null>(null);
  const [deadlineInput, setDeadlineInput] = useState(() => pretty(LEGAL_PRO_DEMO_DEADLINE));
  const [deadline, setDeadline] = useState<DeadlineResult | null>(null);
  const [playbookId, setPlaybookId] = useState('equipment-sale');
  const [assessment, setAssessment] = useState<PlaybookAssessment | null>(null);
  const [authorities, setAuthorities] = useState<LegalAuthority[]>(LEGAL_AUTHORITIES);
  const [kind, setKind] = useState<LegalDocumentKind>('civil-complaint');
  const [work, setWork] = useState<{ draft: { title: string; content: string; issues: Array<{ message: string; severity: string }> }; markdown: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const run = async (key: string, action: () => Promise<void>) => {
    setBusy(key); setError(''); setNotice('');
    try { await action(); } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(''); }
  };
  const parse = <T,>(text: string): T => JSON.parse(text) as T;

  const analyze = () => run('analysis', async () => {
    const response = await window.electron.legalProAnalyze(parse(analysisInput));
    if (!response.ok || !response.analysis) throw new Error(response.error || '分析失败');
    setAnalysis(response.analysis);
    setNotice('已生成要件矩阵、证据链与补材清单；未输出胜诉率。');
  });
  const calculate = () => run('loss', async () => {
    const response = await window.electron.legalProCalculateLoss(parse(lossInput));
    if (!response.ok || !response.result) throw new Error(response.error || '计算失败');
    setLoss(response.result);
    setNotice(`预期情景合计 ${response.result.total} ${response.result.currency}；情景计算不代替律师判断。`);
  });
  const calculateDeadline = () => run('deadline', async () => {
    const response = await window.electron.legalProDeadline(parse(deadlineInput));
    if (!response.ok || !response.result) throw new Error(response.error || '期限计算失败');
    setDeadline(response.result);
    setNotice(`计算日期：${response.result.dueDate}；尚未由律师确认。`);
  });
  const runPlaybook = () => run('playbook', async () => {
    const response = await window.electron.legalProPlaybook({ playbookId, diff: DEMO_DIFF });
    if (!response.ok || !response.assessment) throw new Error(response.error || 'Playbook 执行失败');
    setAssessment(response.assessment);
    setNotice('已将语义差异映射到合同检查项及证据要求。');
  });
  const verify = (authority: LegalAuthority) => run(`authority-${authority.id}`, async () => {
    const response = await window.electron.legalProVerifyAuthority(authority);
    if (!response.ok || !response.authority) throw new Error(response.error || '校验失败');
    setAuthorities((current) => current.map((item) => item.id === authority.id ? response.authority! : item));
    setNotice(response.authority.status === 'official-verified' ? '官方来源及原文已在线核验。' : '未能完成官方核验，不会假称成功。');
  });
  const draftInput = (): DraftInput => ({
    matterName: '设备采购质量争议', claimant: '【原告完整身份信息待填写】', respondent: '【被告完整身份及送达信息待填写】', court: '', kind,
    issues: LEGAL_PRO_DEMO_ISSUES, evidence: LEGAL_PRO_DEMO_EVIDENCE,
    ...(loss ? { loss } : {}), authorities,
  });
  const generate = () => run('draft', async () => {
    const response = await window.electron.legalProDraft(draftInput());
    if (!response.ok || !response.work) throw new Error(response.error || '文书生成失败');
    setWork(response.work);
    setNotice('文书与工作包已生成；占位信息和 QA 均已保留。');
  });
  const exportDocx = () => run('export', async () => {
    if (!work) { setNotice('请先生成文书与工作包'); return; }
    const response = await window.electron.legalProExportDocx(draftInput());
    if (!response.ok) { setError(response.error || '导出失败'); return; }
    setNotice(`DOCX 已导出：${response.path}`);
  });

  if (!active) return <section className="rounded-xl border border-dashed border-stone-300 p-6 text-center dark:border-slate-700" data-testid="legal-pro-inactive"><FiBookOpen className="mx-auto mb-2 text-2xl text-stone-400" /><h3 className="text-sm font-medium">请先启用 lawyer-cn 角色包</h3><p className="mt-2 text-xs text-stone-500 dark:text-slate-400">通用对话保持原样；只有当前对话挂载律师包后，才显示法律专业工具。</p></section>;

  return (
    <div className="space-y-4" data-testid="legal-pro-workspace">
      <div><h3 className="flex items-center gap-2 text-sm font-semibold"><FiShield />律师包 v1.8 · 材料、类案与诉前工作系统</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">争议要件 → 证据链 → 法律资料与合同检查 → 损失与期限 → 诉前文书。每一步保留来源和复核边界。</p></div>
      <div className="flex flex-wrap gap-2" role="tablist">{([['analysis', '要件与证据'], ['research', '资料与 Playbook'], ['calculation', '损失与期限'], ['drafting', '文书与工作包']] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={`${buttonClass} ${tab === id ? 'border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-100' : ''}`} onClick={() => setTab(id)}>{label}</button>)}</div>
      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}

      {tab === 'analysis' ? <section className="space-y-3">
        <label className="text-xs font-medium">案件事实与证据 JSON<textarea aria-label="案件事实与证据" className={`${inputClass} mt-1 min-h-52 font-mono`} value={analysisInput} onChange={(event) => setAnalysisInput(event.target.value)} /></label>
        <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void analyze()}><FiPlay />生成要件与证据链</button>
        {analysis ? <div className="space-y-3">{analysis.issues.map((issue) => <article key={issue.id} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><h4 className="text-sm font-medium">{issue.question}</h4><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">原告：{issue.positions.claimant}<br />被告：{issue.positions.respondent}</p>{issue.paths.map((path) => <div key={path.id} className="mt-2 rounded-lg bg-stone-50 p-2 dark:bg-slate-900/60"><p className="text-xs font-medium">{path.name} · {path.status}</p>{path.elements.map((element) => <div key={element.id} className="mt-2 border-t border-stone-200 pt-2 text-xs dark:border-slate-700"><p>{element.title} · <strong>{element.status}</strong></p><p className="mt-1 text-stone-500 dark:text-slate-400">{element.rule}<br />证明责任：{element.burdenHolder}<br />{element.explanation}</p></div>)}</div>)}</article>)}{analysis.gaps.length ? <article className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/50 dark:bg-amber-950/20"><h4 className="text-xs font-medium">补材与复核清单</h4>{analysis.gaps.map((gap) => <p key={gap.id} className="mt-2 text-xs">{gap.message}</p>)}</article> : null}<details className="text-xs"><summary className="cursor-pointer">查看完整分析 Markdown</summary><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-stone-50 p-3 dark:bg-slate-900/60">{analysisToMarkdown(analysis)}</pre></details></div> : null}
      </section> : null}

      {tab === 'research' ? <section className="space-y-4">
        <div className="space-y-2"><h4 className="text-xs font-medium">法律资料在线核验</h4>{authorities.map((authority) => <article key={authority.id} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><div className="flex flex-wrap items-start justify-between gap-2"><div><h5 className="text-xs font-medium">{authority.law} · {authority.article}</h5><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{authority.quotedText}</p><p className="mt-1 text-[11px] text-stone-400">{authority.sourceUri} · {authority.status}</p>{authority.error ? <p className="mt-1 text-[11px] text-amber-600">{authority.error}</p> : null}</div><button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void verify(authority)}><FiCheckSquare />在线核验</button></div></article>)}</div>
        <div className="space-y-2"><h4 className="text-xs font-medium">合同类型 Playbook</h4><div className="flex flex-wrap gap-2"><select aria-label="合同类型" className={inputClass} value={playbookId} onChange={(event) => setPlaybookId(event.target.value)}>{CONTRACT_PLAYBOOKS.map((playbook) => <option key={playbook.id} value={playbook.id}>{playbook.name}</option>)}</select><button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void runPlaybook()}><FiPlay />映射合同差异</button></div>{assessment ? <div className="space-y-2">{assessment.items.map((item) => <article key={item.id} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><p className="text-xs font-medium">{item.title} · {item.risk}</p><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{item.focus}</p><p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">补材：{item.evidencePrompt}</p>{item.excerpts.map((excerpt) => <p key={excerpt} className="mt-1 rounded bg-stone-50 p-2 text-[11px] dark:bg-slate-900/60">{excerpt}</p>)}</article>)}{assessment.warnings.map((warning) => <p key={warning} className="text-xs text-amber-600">{warning}</p>)}</div> : null}</div>
      </section> : null}

      {tab === 'calculation' ? <section className="space-y-3">
        <label className="text-xs font-medium">损失项目与利息 JSON<textarea aria-label="损失项目" className={`${inputClass} mt-1 min-h-44 font-mono`} value={lossInput} onChange={(event) => setLossInput(event.target.value)} /></label>
        <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void calculate()}><FiPlay />计算损失</button>
        {loss ? <div className="space-y-2">{loss.scenarios.map((scenario) => <article key={scenario.id} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><h4 className="text-xs font-medium">{scenario.name} · {scenario.total} {loss.currency}</h4>{scenario.lines.map((line) => <p key={line.label} className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">{line.label}：{line.formula} = {line.amount}</p>)}</article>)}{loss.warnings.map((warning) => <p key={warning} className="text-xs text-amber-600">{warning}</p>)}<details className="text-xs"><summary className="cursor-pointer">完整计算明细</summary><pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-stone-50 p-3 dark:bg-slate-900/60">{lossToMarkdown(loss)}</pre></details></div> : null}
        <label className="text-xs font-medium">程序期限 JSON<textarea aria-label="程序期限" className={`${inputClass} mt-1 min-h-24 font-mono`} value={deadlineInput} onChange={(event) => setDeadlineInput(event.target.value)} /></label>
        <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void calculateDeadline()}><FiPlay />计算期限</button>
        {deadline ? <article className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><p className="text-xs font-medium">{deadline.label} · {deadline.dueDate}</p><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{deadline.explanation}</p><p className="mt-1 text-[11px] text-amber-600">未由律师确认，不是最终程序结论。</p></article> : null}
      </section> : null}

      {tab === 'drafting' ? <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-2"><label className="text-xs">文书类型<select aria-label="文书类型" className={`${inputClass} ml-2`} value={kind} onChange={(event) => setKind(event.target.value as LegalDocumentKind)}>{KIND_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label><button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void generate()}><FiFileText />生成文书与工作包</button>{work ? <button type="button" className={buttonClass} disabled={Boolean(busy)} onClick={() => void exportDocx()}><FiDownload />导出 DOCX</button> : null}</div>
        {work ? <><div className="space-y-2">{work.draft.issues.map((issue, index) => <p key={index} className={`text-xs ${issue.severity === 'error' ? 'text-rose-600' : 'text-amber-600'}`}>[{issue.severity}] {issue.message}</p>)}</div><pre className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-xl border border-stone-200 bg-white p-4 text-xs leading-6 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-100" data-testid="legal-draft-content">{work.draft.content}</pre></> : null}
      </section> : null}
    </div>
  );
};
