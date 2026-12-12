import React, { useEffect, useRef, useState } from 'react';
import { FiGitMerge, FiFolder, FiStopCircle } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import { showError } from '../../store/errorStore';
import type { SemanticDiffResult } from './types';
import { semanticDiffToMarkdown } from './report';
import { registerEvidenceBundle } from '../evidenceGraph/store';
import { useMatterStore } from '../matters/store';
import { useSemanticReviewInputStore } from '../semanticReview/inputStore';
import { SemanticDiffResultView } from './SemanticDiffResultView';

const inputClass = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

export const SemanticDiffPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const workspaceId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const setSemanticReviewInput = useSemanticReviewInputStore((state) => state.setInput);
  const [leftPath, setLeftPath] = useState('');
  const [rightPath, setRightPath] = useState('');
  const [result, setResult] = useState<SemanticDiffResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestIdRef = useRef('');
  useEffect(() => {
    if (result) registerEvidenceBundle(result, { matterId: workspaceId, bundleId: `semantic:${result.leftPath}:${result.rightPath}` });
  }, [result, workspaceId]);

  const choose = async (side: 'left' | 'right') => {
    const selected = await window.electron.semanticDiffChoose();
    if (selected) (side === 'left' ? setLeftPath : setRightPath)(selected);
  };
  const compare = async () => {
    if (!leftPath || !rightPath) { setError(zh ? '请先选择新旧两份文档' : 'Choose both document versions'); return; }
    setBusy(true); setError(''); setResult(null);
    const requestId = crypto.randomUUID();
    requestIdRef.current = requestId;
    try {
      const response = await window.electron.semanticDiffCompare({ leftPath, rightPath, requestId });
      if (response.ok && response.result) {
        setResult(response.result);
        if (response.left && response.right) setSemanticReviewInput({ diff: response.result, left: response.left, right: response.right });
      }
      else setError(response.error || (zh ? '文档比较失败' : 'Document comparison failed'));
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { if (requestIdRef.current === requestId) requestIdRef.current = ''; setBusy(false); }
  };
  const exportReport = async (format: 'md' | 'docx' | 'pdf') => {
    if (!result) return;
    const content = semanticDiffToMarkdown(result);
    const response = format === 'md'
      ? await window.electron.saveTextFile({ defaultName: 'semantic-diff.md', content, filters: [{ name: 'Markdown', extensions: ['md'] }] })
      : await window.electron.saveAssistantExport({ format, content, defaultBaseName: 'semantic-diff' });
    if (!response.ok && response.error) showError('common.operationFailed', { detail: response.error });
  };

  return (
    <div className="space-y-4" data-testid="semantic-diff-panel">
      <div><h3 className="text-sm font-medium">{zh ? '文档语义差异与一致性' : 'Document semantic diff & consistency'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '结构化比较条款、主体、日期、金额、表格和附件；每项变化保留来源位置。' : 'Compare clauses, parties, dates, amounts, tables and attachments with source anchors.'}</p></div>
      <div className="grid gap-2 md:grid-cols-2">
        {(['left', 'right'] as const).map((side) => {
          const value = side === 'left' ? leftPath : rightPath;
          return <div key={side} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><p className="mb-2 text-xs font-medium">{side === 'left' ? (zh ? '旧版 / 左文档' : 'Old / left') : (zh ? '新版 / 右文档' : 'New / right')}</p><div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs text-stone-500 dark:text-slate-400" title={value}>{value ? fileName(value) : (zh ? '尚未选择' : 'Not selected')}</span><button type="button" aria-label={side === 'left' ? (zh ? '选择旧版文档' : 'Choose old document') : (zh ? '选择新版文档' : 'Choose new document')} className={`${inputClass} inline-flex items-center gap-1`} onClick={() => void choose(side)}><FiFolder />{zh ? '选择' : 'Choose'}</button></div></div>;
        })}
      </div>
      <div className="flex gap-2"><button type="button" disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-45" onClick={() => void compare()}><FiGitMerge />{busy ? (zh ? '正在解析与比较…' : 'Analyzing…') : (zh ? '开始语义比较' : 'Compare documents')}</button>{busy ? <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-2 text-xs text-rose-600" onClick={() => { if (requestIdRef.current) void window.electron.semanticDiffCancel(requestIdRef.current); }}><FiStopCircle />{zh ? '取消' : 'Cancel'}</button> : null}</div>
      <p className="text-[11px] text-stone-500 dark:text-slate-400">支持 MD、TXT、DOCX、PDF、XLSX、XLSM、CSV。{zh ? '确定性规则仅用于复核，不构成法律意见。' : 'Deterministic checks assist review and are not legal advice.'}</p>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
      {result ? <SemanticDiffResultView result={result} zh={zh} onExport={(format) => void exportReport(format)} /> : null}
    </div>
  );
};

export default SemanticDiffPanel;
