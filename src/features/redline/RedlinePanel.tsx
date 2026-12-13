import React, { useEffect, useState } from 'react';
import {
  FiArrowDown,
  FiArrowUp,
  FiDownload,
  FiFileText,
  FiFolder,
  FiPlay,
  FiRotateCcw,
  FiTrash2,
} from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import { redlineChoose, redlineExportDocx, redlineRun } from './api';
import {
  formatRedlineAnchor,
  REDLINE_CHANGE_KIND_LABELS,
  REDLINE_CHANGE_TYPE_LABELS,
  REVIEW_STATUS_LABELS,
} from './report';
import { redlineToMarkdown } from './report';
import {
  getReviewDecision,
  summarizeReviewDecisions,
  useRedlineReviewStore,
} from './reviewStore';
import {
  REDLINE_MAX_VERSIONS,
  REDLINE_MIN_VERSIONS,
  sourceVersionIndex,
  VISUAL_REDLINE_DISCLAIMER,
  type RedlineChange,
  type RedlineReport,
  type ReviewStatus,
} from './types';
import type { SourceAnchor } from '../semanticDiff/types';
import { registerEvidenceBundle } from '../evidenceGraph/store';
import { useMatterStore } from '../matters/store';
import { registerRedlineReport } from './reportStore';
import { SideBySideReviewPanel } from './SideBySideReviewPanel';

const inputClass = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const englishStatusLabels: Record<ReviewStatus, string> = {
  pending: 'Pending', accepted: 'Accepted by reviewer', rejected: 'Rejected by reviewer', note: 'Reviewer note',
};

function fileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

const SourceButton: React.FC<{
  anchor: SourceAnchor;
  versionIndex: number;
  prefix?: string;
}> = ({ anchor, versionIndex, prefix }) => (
  <button
    type="button"
    className="inline-flex items-center gap-1 text-left text-[10px] text-sky-700 hover:underline dark:text-sky-300"
    title={formatRedlineAnchor(anchor, versionIndex)}
    onClick={() => void window.electron.openLocalFile({ path: anchor.path })}
  >
    <FiFileText />{prefix}V{versionIndex + 1} · {fileName(anchor.path)} · L{anchor.line}{anchor.cell ? ` · ${anchor.cell}` : ''}
  </button>
);

const ChangeSource: React.FC<{ change: RedlineChange; anchor: SourceAnchor }> = ({ change, anchor }) => (
  <SourceButton anchor={anchor} versionIndex={sourceVersionIndex(change, anchor)} />
);

export const RedlinePanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const workspaceId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const [paths, setPaths] = useState<string[]>([]);
  const [report, setReport] = useState<RedlineReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'side-by-side'>('list');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const decisionsByReport = useRedlineReviewStore((state) => state.decisions);
  const setDecision = useRedlineReviewStore((state) => state.setDecision);
  const setNote = useRedlineReviewStore((state) => state.setNote);
  const decisions = report ? decisionsByReport[report.id] : undefined;
  const reviewSummary = report
    ? summarizeReviewDecisions(report.changes.map((change) => change.id), decisions)
    : { pending: 0, accepted: 0, rejected: 0, note: 0 };
  const statusLabels = zh ? REVIEW_STATUS_LABELS : englishStatusLabels;
  useEffect(() => {
    if (!report) return;
    registerRedlineReport(report, workspaceId);
    for (const comparison of report.comparisons) registerEvidenceBundle(comparison.diff, { matterId: workspaceId, bundleId: `redline:${report.id}:${comparison.id}` });
  }, [report, workspaceId]);

  const replacePaths = (next: string[]): void => {
    setPaths(next);
    setReport(null);
    setNotice('');
    setError('');
  };

  const addVersions = async (): Promise<void> => {
    if (paths.length >= REDLINE_MAX_VERSIONS) {
      setError(zh ? `最多 ${REDLINE_MAX_VERSIONS} 个版本` : `At most ${REDLINE_MAX_VERSIONS} versions`);
      return;
    }
    try {
      const selected = await redlineChoose();
      if (!selected.length) return;
      const merged = [...paths];
      for (const filePath of selected) {
        if (!merged.includes(filePath) && merged.length < REDLINE_MAX_VERSIONS) merged.push(filePath);
      }
      replacePaths(merged);
      if (merged.length === REDLINE_MAX_VERSIONS && selected.some((filePath) => !paths.includes(filePath))) {
        setNotice(zh ? `已保留前 ${REDLINE_MAX_VERSIONS} 个版本` : `Kept the first ${REDLINE_MAX_VERSIONS} versions`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const moveVersion = (index: number, offset: -1 | 1): void => {
    const target = index + offset;
    if (target < 0 || target >= paths.length) return;
    const next = [...paths];
    [next[index], next[target]] = [next[target] as string, next[index] as string];
    replacePaths(next);
  };

  const run = async (): Promise<void> => {
    if (paths.length < REDLINE_MIN_VERSIONS || paths.length > REDLINE_MAX_VERSIONS) {
      setError(zh ? `请按时间顺序添加 ${REDLINE_MIN_VERSIONS}–${REDLINE_MAX_VERSIONS} 个版本` : `Add ${REDLINE_MIN_VERSIONS}–${REDLINE_MAX_VERSIONS} versions in chronological order`);
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    setReport(null);
    try {
      const response = await redlineRun(paths);
      if (response.ok && response.report) setReport(response.report);
      else setError(response.ok ? (zh ? '比较未返回报告' : 'No report returned') : response.error);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const exportDocx = async (mode: 'visual' | 'track-changes' = 'visual'): Promise<void> => {
    if (!report) return;
    setExporting(true);
    setError('');
    try {
      const response = await redlineExportDocx({
        report,
        decisions: decisions || {},
        ...(mode === 'track-changes' ? { mode: 'track-changes' as const } : {}),
      });
      if (response.ok && response.path) {
        const label = mode === 'track-changes'
          ? (zh ? '已导出 Word 原生修订批注版 DOCX' : 'Track-Changes DOCX exported')
          : (zh ? '已导出视觉红线 DOCX' : 'Visual-redline DOCX exported');
        setNotice(`${label}：${response.path}`);
      } else if (!response.canceled) {
        setError(response.error || (zh ? 'DOCX 导出失败' : 'DOCX export failed'));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setExporting(false);
    }
  };

  const exportMarkdown = async (): Promise<void> => {
    if (!report) return;
    const response = await window.electron.saveTextFile({
      defaultName: 'redline-report.md',
      content: redlineToMarkdown(report, decisions || {}),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (response.ok && response.path) setNotice(`${zh ? '已导出 Markdown' : 'Markdown exported'}：${response.path}`);
    else if (!response.ok && response.error) setError(response.error);
  };

  return (
    <div className="space-y-4" data-testid="redline-panel">
      <div>
        <h3 className="text-sm font-medium">{zh ? '多版本文档审查与 Word 视觉红线' : 'Multi-version review & Word visual redline'}</h3>
        <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '按时间顺序比较 2–8 个版本，追踪条款演变与改回早期值；所有决定均由人工作出。' : 'Compare 2–8 ordered versions, trace clause history and reversions; every decision is manual.'}</p>
        <p className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-2 text-xs text-blue-800 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-200" data-testid="visual-redline-disclaimer">
          {zh ? `这是视觉红线而非 Word 修订标记（tracked changes）。${VISUAL_REDLINE_DISCLAIMER}` : 'This is visual redlining, not Word tracked changes. Deletions are red strikethrough and insertions are blue underline; nothing is automatically accepted or rejected.'}
        </p>
      </div>

      <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700" aria-label={zh ? '版本列表' : 'Version list'}>
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-medium">{zh ? '版本顺序（最早 → 最新）' : 'Version order (oldest → newest)'} · {paths.length}/{REDLINE_MAX_VERSIONS}</h4>
          <button type="button" className={`${inputClass} inline-flex items-center gap-1`} onClick={() => void addVersions()}><FiFolder />{zh ? '添加版本' : 'Add versions'}</button>
        </div>
        {!paths.length ? <p className="text-xs text-stone-500 dark:text-slate-400">{zh ? '可多选文档；添加后可调整顺序。' : 'Select multiple documents, then reorder them.'}</p> : null}
        <ol className="space-y-1.5">
          {paths.map((filePath, index) => (
            <li key={`${filePath}-${index}`} className="flex items-center gap-1.5 rounded-lg bg-stone-50 p-2 dark:bg-slate-900/60" data-testid={`redline-version-${index}`}>
              <span className="w-7 shrink-0 text-xs font-semibold">V{index + 1}</span>
              <span className="min-w-0 flex-1 truncate text-xs" title={filePath} data-testid={`redline-version-path-${index}`}>{filePath}</span>
              <button type="button" aria-label={`${zh ? '上移版本' : 'Move version up'} ${index + 1}`} disabled={index === 0} className="rounded p-1 text-xs disabled:opacity-30" onClick={() => moveVersion(index, -1)}><FiArrowUp /></button>
              <button type="button" aria-label={`${zh ? '下移版本' : 'Move version down'} ${index + 1}`} disabled={index === paths.length - 1} className="rounded p-1 text-xs disabled:opacity-30" onClick={() => moveVersion(index, 1)}><FiArrowDown /></button>
              <button type="button" aria-label={`${zh ? '移除版本' : 'Remove version'} ${index + 1}`} className="rounded p-1 text-xs text-rose-600" onClick={() => replacePaths(paths.filter((_item, itemIndex) => itemIndex !== index))}><FiTrash2 /></button>
            </li>
          ))}
        </ol>
        <button type="button" disabled={busy || paths.length < REDLINE_MIN_VERSIONS} className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-45" onClick={() => void run()}><FiPlay />{busy ? (zh ? '正在比较…' : 'Comparing…') : (zh ? '运行多版本审查' : 'Run multi-version review')}</button>
      </section>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
      {notice ? <p role="status" className="break-all text-xs text-emerald-600">{notice}</p> : null}

      {report ? <section className="space-y-4 rounded-xl border border-stone-200 p-3 dark:border-slate-700" data-testid="redline-report">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h4 className="text-sm font-medium">{zh ? '审查报告' : 'Review report'}</h4><p className="mt-1 text-[10px] text-stone-500">{report.id} · {zh ? '人工决定会持久化，重新打开仍为待审查/已人工处理状态。' : 'Human decisions persist across sessions.'}</p></div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={`${inputClass} ${viewMode === 'side-by-side' ? 'border-cyan-600 text-cyan-700 dark:text-cyan-300' : ''}`} onClick={() => setViewMode((v) => v === 'list' ? 'side-by-side' : 'list')}>
              {viewMode === 'side-by-side' ? (zh ? '切换逐项列表' : 'List view') : (zh ? '原文双栏审阅' : 'Side-by-side review')}
            </button>
            <button type="button" className={inputClass} onClick={() => void exportMarkdown()}><FiDownload className="mr-1 inline" />Markdown</button>
            <button type="button" disabled={exporting} className={inputClass} onClick={() => void exportDocx('visual')}><FiDownload className="mr-1 inline" />{exporting ? (zh ? '导出中…' : 'Exporting…') : (zh ? 'Word 视觉红线' : 'Word visual redline')}</button>
            <button type="button" disabled={exporting} className={`${inputClass} border-cyan-700 text-cyan-700 dark:border-cyan-600 dark:text-cyan-300`} onClick={() => void exportDocx('track-changes')}><FiDownload className="mr-1 inline" />{zh ? 'Word 修订批注版' : 'Word Track Changes'}</button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4 lg:grid-cols-8">{[
          [zh ? '变化' : 'Changes', report.summary.totalChanges], [zh ? '改回' : 'Reverted', report.summary.revertedChanges],
          [zh ? '待审查' : 'Pending', reviewSummary.pending], [zh ? '人工接受' : 'Accepted', reviewSummary.accepted],
          [zh ? '人工拒绝' : 'Rejected', reviewSummary.rejected], [zh ? '备注' : 'Notes', reviewSummary.note],
          [zh ? '相邻比较' : 'Comparisons', report.comparisons.length], [zh ? '完整性警告' : 'Incomplete', report.summary.incompleteComparisons],
        ].map(([label, value]) => <div key={String(label)} className="rounded-lg bg-stone-50 p-2 dark:bg-slate-900/60"><p className="text-base font-semibold">{value}</p><p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">{label}</p></div>)}</div>

        <details open><summary className="cursor-pointer text-sm font-medium">{zh ? '版本时间线' : 'Version timeline'}</summary><ol className="mt-2 space-y-1 border-l border-stone-300 pl-3 dark:border-slate-600">{report.timeline.map((entry) => <li key={entry.versionId} className="text-xs" data-testid={`redline-timeline-v${entry.versionIndex + 1}`}><span className="font-medium">V{entry.versionIndex + 1}</span> · {fileName(entry.path)}{entry.comparisonId ? <span className="text-stone-500"> · +{entry.added} / -{entry.deleted} / ~{entry.modified} / {zh ? '改回' : 'reverted'} {entry.reverted}</span> : <span className="text-stone-500"> · {zh ? '基线版本' : 'Baseline'}</span>}</li>)}</ol></details>

        {report.reversions.length ? <details open className="rounded-lg border border-amber-200 bg-amber-50 p-2 dark:border-amber-900/50 dark:bg-amber-950/20"><summary className="cursor-pointer text-sm font-medium"><FiRotateCcw className="mr-1 inline" />{zh ? '改回早期值（保留来源）' : 'Reverted to earlier values (with sources)'} ({report.reversions.length})</summary><div className="mt-2 space-y-2">{report.reversions.map((reversion) => <article key={reversion.changeId} className="text-xs" data-testid={`reversion-${reversion.changeId}`}><p>V{reversion.earlierVersionIndex + 1} → V{reversion.restoredVersionIndex + 1} · {reversion.restoredValue.value}</p><div className="mt-1 flex flex-wrap gap-2"><SourceButton anchor={reversion.earlierValue.anchor} versionIndex={reversion.earlierVersionIndex} prefix={zh ? '早期来源 ' : 'Earlier '}/><SourceButton anchor={reversion.restoredValue.anchor} versionIndex={reversion.restoredVersionIndex} prefix={zh ? '恢复来源 ' : 'Restored '}/></div></article>)}</div></details> : null}

        <details><summary className="cursor-pointer text-sm font-medium">{zh ? '条款变化汇总' : 'Clause change summary'} ({report.clauseSummaries.length})</summary><div className="mt-2 space-y-1">{report.clauseSummaries.map((clause) => <p key={clause.key} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/60">{clause.label} · {zh ? '变化' : 'changes'} {clause.totalChanges} · {zh ? '改回' : 'reverted'} {clause.revertedChanges} · {clause.versionIndexes.map((index) => `V${index + 1}`).join(' → ')}</p>)}</div></details>

        {viewMode === 'side-by-side' ? (
          <SideBySideReviewPanel
            documentTitle={report.versions.map((v) => fileName(v.path)).join(' → ')}
            clauses={report.changes.map((change) => ({
              id: change.id,
              label: change.clauseTitle || change.label,
              locator: change.left?.anchor ? `V${change.fromVersionIndex + 1} · L${change.left.anchor.line}` : `V${change.toVersionIndex + 1}`,
              text: change.left?.value || change.right?.value || '—',
            }))}
            findings={report.changes.map((change) => {
              const decision = getReviewDecision(decisions, change.id);
              return {
                id: change.id,
                anchorId: change.id,
                severity: change.reverted || change.changeType === 'deleted' ? 'high' : change.changeType === 'modified' ? 'medium' : 'low',
                title: `${change.label}（V${change.fromVersionIndex + 1} → V${change.toVersionIndex + 1}）`,
                beforeText: change.left?.value,
                afterText: change.right?.value,
                comment: decision.note || `${REDLINE_CHANGE_KIND_LABELS[change.kind]} · ${REDLINE_CHANGE_TYPE_LABELS[change.changeType]}`,
                decision: decision.status === 'accepted' || decision.status === 'rejected' ? decision.status : 'pending',
              };
            })}
            onDecide={(findingId, nextStatus) => {
              const cur = getReviewDecision(decisions, findingId);
              setDecision(report.id, findingId, nextStatus, cur.note);
            }}
            onExportTrackChanges={() => void exportDocx('track-changes')}
          />
        ) : <details open><summary className="cursor-pointer text-sm font-medium">{zh ? '逐项人工审查' : 'Item-by-item human review'} ({report.changes.length})</summary><div className="mt-2 space-y-3">{report.changes.map((change) => {
          const decision = getReviewDecision(decisions, change.id);
          return <article key={change.id} className="rounded-lg border border-stone-200 p-3 text-xs dark:border-slate-700" data-testid={`redline-change-${change.id}`}>
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{change.label}</span><span>{REDLINE_CHANGE_KIND_LABELS[change.kind]} · {REDLINE_CHANGE_TYPE_LABELS[change.changeType]}</span><span className="text-stone-500">V{change.fromVersionIndex + 1} → V{change.toVersionIndex + 1}</span>{change.reverted && change.reversion ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">reverted · V{change.reversion.earlierVersionIndex + 1}</span> : null}</div>
            <div className="mt-2 grid gap-2 md:grid-cols-2"><div className="rounded bg-rose-50/60 p-2 dark:bg-rose-950/20"><p className="mb-1 text-[10px] text-stone-500">{zh ? '删除/旧值（红色删除线）' : 'Deleted/old (red strikethrough)'}</p>{change.left ? <><del className="whitespace-pre-wrap text-rose-700 decoration-2 dark:text-rose-300">{change.left.value}</del><div className="mt-1"><ChangeSource change={change} anchor={change.left.anchor} /></div></> : '—'}</div><div className="rounded bg-blue-50/60 p-2 dark:bg-blue-950/20"><p className="mb-1 text-[10px] text-stone-500">{zh ? '插入/新值（蓝色下划线）' : 'Inserted/new (blue underline)'}</p>{change.right ? <><ins className="whitespace-pre-wrap text-blue-700 decoration-2 dark:text-blue-300">{change.right.value}</ins><div className="mt-1"><ChangeSource change={change} anchor={change.right.anchor} /></div></> : '—'}</div></div>
            {change.reversion ? <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{zh ? '早期值来源' : 'Earlier source'}: {formatRedlineAnchor(change.reversion.earlierValue.anchor, change.reversion.earlierVersionIndex)}</p> : null}
            <div className="mt-3 grid gap-2 sm:grid-cols-[180px_1fr]"><label className="text-[11px]">{zh ? '人工决定（不会自动接受）' : 'Human decision (never auto-accepted)'}<select aria-label={`${zh ? '审查决定' : 'Review decision'} ${change.id}`} className={`${inputClass} mt-1 w-full`} value={decision.status} onChange={(event) => setDecision(report.id, change.id, event.target.value as ReviewStatus, decision.note)}>{(['pending', 'accepted', 'rejected', 'note'] as const).map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}</select></label><label className="text-[11px]">{zh ? '备注' : 'Note'}<input aria-label={`${zh ? '审查备注' : 'Review note'} ${change.id}`} className={`${inputClass} mt-1 w-full`} value={decision.note} placeholder={zh ? '可记录审查依据；保存备注不会自动接受变化' : 'Review rationale; a note never auto-accepts'} onChange={(event) => setNote(report.id, change.id, event.target.value)} /></label></div>
          </article>;
        })}</div></details>}
      </section> : null}
    </div>
  );
};
