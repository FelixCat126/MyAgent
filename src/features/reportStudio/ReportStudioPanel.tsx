import React, { useEffect, useMemo, useState } from 'react';
import { FiArrowDown, FiArrowUp, FiDownload, FiFileText, FiPlus, FiTrash2 } from 'react-icons/fi';
import { buildEvidenceGraph, claimSources } from '../evidenceGraph/graph';
import { formatSourceAnchor } from '../evidenceGraph/anchors';
import { useEvidenceStore } from '../evidenceGraph/store';
import { researchBundlesFromRuntime } from '../evidenceGraph/runtime';
import type { RuntimeSnapshot } from '../runtime/api';
import { reportStudioExportDocx, reportStudioExportPdf } from './api';
import { reportToMarkdown } from './markdown';
import { createCitationFromEvidenceClaim } from './model';
import { ReportBlockEditor } from './ReportBlockEditor';
import { ReportPreview } from './ReportPreview';
import { useReportStudioStore } from './store';
import { getReportTemplate, REPORT_BLOCK_LABELS, REPORT_TEMPLATES } from './templates';
import { REPORT_BLOCK_KINDS, type ReportBlockKind, type ReportTemplateId } from './types';

const inputClass = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const buttonClass = 'inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs hover:bg-stone-50 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-800';
type StudioView = 'edit' | 'preview' | 'markdown';
type ExportKind = 'docx' | 'pdf' | 'markdown';

export interface ReportStudioPanelProps {
  /** Controlled evidence scope; omit to use EvidenceGraph's persisted active matter. */
  matterId?: string;
}

export const ReportStudioPanel: React.FC<ReportStudioPanelProps> = ({ matterId }) => {
  const draft = useReportStudioStore((state) => state.draft);
  const setTitle = useReportStudioStore((state) => state.setTitle);
  const applyTemplate = useReportStudioStore((state) => state.applyTemplate);
  const updateStyle = useReportStudioStore((state) => state.updateStyle);
  const addBlock = useReportStudioStore((state) => state.addBlock);
  const updateBlock = useReportStudioStore((state) => state.updateBlock);
  const moveBlock = useReportStudioStore((state) => state.moveBlock);
  const removeBlock = useReportStudioStore((state) => state.removeBlock);
  const insertCitation = useReportStudioStore((state) => state.insertCitation);
  const removeCitation = useReportStudioStore((state) => state.removeCitation);
  const bundles = useEvidenceStore((state) => state.bundles);
  const storedMatterId = useEvidenceStore((state) => state.activeMatterId);
  const [runtime, setRuntime] = useState<RuntimeSnapshot | null>(null);
  useEffect(() => {
    let mounted = true;
    void window.electron.runtimeGetState().then((snapshot) => { if (mounted) setRuntime(snapshot); }).catch(() => undefined);
    return window.electron.onRuntimeChanged((snapshot) => { if (mounted) setRuntime(snapshot); });
  }, []);
  const runtimeBundles = useMemo(() => researchBundlesFromRuntime(runtime, matterId ?? storedMatterId), [runtime, matterId, storedMatterId]);
  const allBundles = useMemo(() => [...new Map([...bundles, ...runtimeBundles].map((bundle) => [bundle.id, bundle])).values()], [bundles, runtimeBundles]);
  const graph = useMemo(() => buildEvidenceGraph(allBundles, matterId ?? storedMatterId), [allBundles, matterId, storedMatterId]);
  const [view, setView] = useState<StudioView>('edit');
  const [newBlockKind, setNewBlockKind] = useState<ReportBlockKind>('summary');
  const [claimId, setClaimId] = useState('');
  const [targetBlockId, setTargetBlockId] = useState('');
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const listener = (event: Event) => {
      const templateId = (event as CustomEvent<{ templateId?: ReportTemplateId }>).detail?.templateId;
      if (!templateId || !REPORT_TEMPLATES.some((item) => item.id === templateId)) return;
      applyTemplate(templateId);
      setView('edit');
    };
    window.addEventListener('myagent-open-report-template', listener);
    return () => window.removeEventListener('myagent-open-report-template', listener);
  }, [applyTemplate]);
  const selectedClaim = graph.claims.find((claim) => claim.id === claimId) ?? graph.claims[0];
  const targetBlock = draft.blocks.find((block) => block.id === targetBlockId) ?? draft.blocks[0];
  const markdown = useMemo(() => reportToMarkdown(draft), [draft]);
  const template = getReportTemplate(draft.templateId);

  const changeTemplate = (templateId: ReportTemplateId): void => {
    applyTemplate(templateId);
    setTargetBlockId('');
    setNotice(`已应用${getReportTemplate(templateId).name}，区块已按模板初始化`);
    setError('');
  };

  const insertEvidence = (): void => {
    setError('');
    setNotice('');
    try {
      if (!selectedClaim || !targetBlock) throw new Error('请先选择声明和目标区块');
      const citation = createCitationFromEvidenceClaim(graph, selectedClaim.id);
      if (!insertCitation(targetBlock.id, citation)) throw new Error('引用未通过来源锚点校验');
      setNotice(`已将声明及 ${citation.sources.length} 个来源插入“${targetBlock.title}”`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const exportNative = async (kind: 'docx' | 'pdf'): Promise<void> => {
    setExporting(kind);
    setError('');
    setNotice('');
    try {
      const response = kind === 'docx'
        ? await reportStudioExportDocx({ draft })
        : await reportStudioExportPdf({ draft });
      if (response.ok) setNotice(`已导出 ${kind.toUpperCase()}：${response.path}`);
      else if (!response.canceled) setError(response.error || `${kind.toUpperCase()} 导出失败`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setExporting(null);
    }
  };

  const exportMarkdown = async (): Promise<void> => {
    setExporting('markdown');
    setError('');
    setNotice('');
    try {
      const response = await window.electron.saveTextFile({
        defaultName: `${draft.title.trim() || template.title}.md`,
        content: markdown,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (response.ok && response.path) setNotice(`已导出 Markdown：${response.path}`);
      else if (response.error) setError(response.error);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="report-studio-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">报告工作室与原生 Word 交付</h2>
          <p className="mt-1 max-w-3xl text-xs text-stone-500 dark:text-slate-400">编辑、排序并持久化报告区块；声明和来源以快照写入草稿。diff 在 DOCX 中是真正的 w:ins / w:del 修订，而非视觉红线。</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} disabled={exporting !== null} onClick={() => void exportMarkdown()}><FiFileText />Markdown</button>
          <button type="button" className={buttonClass} disabled={exporting !== null} onClick={() => void exportNative('pdf')}><FiDownload />{exporting === 'pdf' ? '导出中…' : '导出 PDF'}</button>
          <button type="button" className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40" disabled={exporting !== null} onClick={() => void exportNative('docx')}><FiDownload />{exporting === 'docx' ? '导出中…' : '导出 DOCX'}</button>
        </div>
      </div>

      <section className="grid gap-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700 lg:grid-cols-[1fr_2fr]" aria-label="报告模板与版式">
        <label className="text-[11px] text-stone-500">报告模板
          <select aria-label="报告模板" className={`${inputClass} mt-1 w-full`} value={draft.templateId} onChange={(event) => changeTemplate(event.target.value as ReportTemplateId)}>
            {REPORT_TEMPLATES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <span className="mt-1 block">{template.description}</span>
        </label>
        <label className="text-[11px] text-stone-500">报告标题
          <input aria-label="报告标题" className={`${inputClass} mt-1 w-full`} value={draft.title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        {(['bodyFont', 'headingFont', 'header', 'footer'] as const).map((field) => <label key={field} className="text-[11px] text-stone-500">{{ bodyFont: '正文字体', headingFont: '标题字体', header: '页眉', footer: '页脚' }[field]}
          <input aria-label={{ bodyFont: '正文字体', headingFont: '标题字体', header: '页眉', footer: '页脚' }[field]} className={`${inputClass} mt-1 w-full`} value={draft.style[field]} onChange={(event) => updateStyle({ [field]: event.target.value })} />
        </label>)}
      </section>

      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="break-all text-xs text-emerald-600">{notice}</p> : null}

      <div role="tablist" aria-label="报告工作视图" className="flex gap-1 border-b border-stone-200 dark:border-slate-700">
        {([['edit', '编辑区块'], ['preview', '真实预览'], ['markdown', 'Markdown']] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={view === key} className={`border-b-2 px-3 py-2 text-xs ${view === key ? 'border-primary-500 text-primary-600 dark:text-primary-300' : 'border-transparent text-stone-500'}`} onClick={() => setView(key)}>{label}</button>)}
      </div>

      {view === 'edit' ? <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-2 rounded-xl bg-stone-50 p-3 dark:bg-slate-900/60">
            <label className="text-[11px] text-stone-500">新区块类型
              <select aria-label="新区块类型" className={`${inputClass} mt-1 block`} value={newBlockKind} onChange={(event) => setNewBlockKind(event.target.value as ReportBlockKind)}>{REPORT_BLOCK_KINDS.map((kind) => <option key={kind} value={kind}>{REPORT_BLOCK_LABELS[kind]}</option>)}</select>
            </label>
            <button type="button" className={buttonClass} onClick={() => { const block = addBlock(newBlockKind); setTargetBlockId(block.id); }}><FiPlus />添加区块</button>
            <span className="text-[11px] text-stone-400">{draft.blocks.length} 个区块 · 自动持久化</span>
          </div>

          {draft.blocks.map((block, index) => <article key={block.id} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700" data-testid={`report-block-${block.id}`}>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold">{index + 1}. {REPORT_BLOCK_LABELS[block.kind]} <span className="ml-1 font-normal text-stone-400">{block.id}</span></h3>
              <div className="flex gap-1">
                <button type="button" aria-label={`上移区块 ${index + 1}`} title="上移" disabled={index === 0} className={buttonClass} onClick={() => moveBlock(block.id, index - 1)}><FiArrowUp /></button>
                <button type="button" aria-label={`下移区块 ${index + 1}`} title="下移" disabled={index === draft.blocks.length - 1} className={buttonClass} onClick={() => moveBlock(block.id, index + 1)}><FiArrowDown /></button>
                <button type="button" aria-label={`删除区块 ${index + 1}`} title="删除" className={`${buttonClass} text-rose-600`} onClick={() => removeBlock(block.id)}><FiTrash2 /></button>
              </div>
            </div>
            <ReportBlockEditor block={block} index={index} onChange={(patch) => updateBlock(block.id, patch)} onRemoveCitation={(citationId) => removeCitation(block.id, citationId)} />
          </article>)}
          {!draft.blocks.length ? <p className="rounded-xl border border-dashed border-stone-300 p-8 text-center text-xs text-stone-500 dark:border-slate-700">尚无区块，请从上方添加。</p> : null}
        </div>

        <aside className="h-fit space-y-3 rounded-xl border border-sky-200 bg-sky-50/40 p-3 dark:border-sky-900 dark:bg-sky-950/10" aria-label="EvidenceGraph 引用">
          <div><h3 className="text-xs font-semibold">插入 EvidenceGraph claim + source</h3><p className="mt-1 text-[11px] text-stone-500">只插入有真实回链的声明；来源定位与原文摘录会随草稿保存。</p></div>
          <label className="block text-[11px] text-stone-500">证据声明
            <select aria-label="证据声明" className={`${inputClass} mt-1 w-full`} value={selectedClaim?.id ?? ''} disabled={!graph.claims.length} onChange={(event) => setClaimId(event.target.value)}>
              {!graph.claims.length ? <option value="">当前范围无声明</option> : null}
              {graph.claims.map((claim) => <option key={claim.id} value={claim.id}>{claim.text}（{claimSources(graph, claim.id).length} 个来源）</option>)}
            </select>
          </label>
          <label className="block text-[11px] text-stone-500">引用目标区块
            <select aria-label="引用目标区块" className={`${inputClass} mt-1 w-full`} value={targetBlock?.id ?? ''} disabled={!draft.blocks.length} onChange={(event) => setTargetBlockId(event.target.value)}>
              {!draft.blocks.length ? <option value="">无可用区块</option> : null}
              {draft.blocks.map((block, index) => <option key={block.id} value={block.id}>{index + 1}. {block.title}</option>)}
            </select>
          </label>
          {selectedClaim ? <div className="rounded-lg bg-white p-2 text-[11px] dark:bg-slate-900/60"><p>{selectedClaim.text}</p><ul className="mt-2 space-y-1">{claimSources(graph, selectedClaim.id).map(({ edge, source }) => <li key={edge.id} className="break-all text-sky-700 dark:text-sky-300">[{source.ref}] {source.title}<span className="block">{edge.relation} · {formatSourceAnchor(edge.anchor)}</span></li>)}</ul></div> : null}
          <button type="button" className={buttonClass} disabled={!selectedClaim || !targetBlock} onClick={insertEvidence}><FiPlus />插入声明与来源</button>
        </aside>
      </div> : null}

      {view === 'preview' ? <ReportPreview draft={draft} /> : null}
      {view === 'markdown' ? <pre className="max-h-[760px] overflow-auto whitespace-pre-wrap rounded-xl bg-stone-950 p-4 text-xs leading-6 text-stone-100" data-testid="report-markdown">{markdown}</pre> : null}
    </div>
  );
};

export default ReportStudioPanel;
