import React, { useState } from 'react';
import { FiCheck, FiDownload, FiMapPin, FiX } from 'react-icons/fi';

export interface OriginalClauseAnchor {
  id: string;
  label: string;
  locator?: string;
  text: string;
}

export interface ReviewFindingItem {
  id: string;
  anchorId: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  beforeText?: string;
  afterText?: string;
  comment: string;
  decision?: 'pending' | 'accepted' | 'rejected';
}

export interface SideBySideReviewPanelProps {
  documentTitle: string;
  clauses: readonly OriginalClauseAnchor[];
  findings: readonly ReviewFindingItem[];
  onDecide?: (findingId: string, decision: 'accepted' | 'rejected') => void;
  onExportTrackChanges?: () => void;
}

const SEVERITY_BADGE: Record<ReviewFindingItem['severity'], string> = {
  high: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
  medium: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
  low: 'bg-stone-100 text-stone-600 dark:bg-slate-800 dark:text-slate-300',
};

/**
 * Side-by-side original document & structured review panel:
 * clicking any finding on the right highlights and focuses the anchored clause on the left,
 * with per-item accept/reject controls and Word Track Changes (.docx) export hook.
 */
export const SideBySideReviewPanel: React.FC<SideBySideReviewPanelProps> = ({
  documentTitle,
  clauses,
  findings,
  onDecide,
  onExportTrackChanges,
}) => {
  const [activeAnchorId, setActiveAnchorId] = useState<string | null>(findings[0]?.anchorId ?? null);

  const focusAnchor = (anchorId: string) => {
    setActiveAnchorId(anchorId);
    const element = document.querySelector(`[data-testid="clause-anchor-${anchorId}"]`);
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  return (
    <section className="space-y-4" data-testid="side-by-side-review-panel" aria-label="原文双栏对照审阅">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-stone-900 dark:text-slate-100">{documentTitle} · 原文双栏审阅</h3>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
            点击右侧审阅意见可直接定位并高亮左侧原文条款，支持逐条采纳/拒绝并导出带 Word 修订痕迹的交付文档。
          </p>
        </div>
        {onExportTrackChanges ? (
          <button
            type="button"
            onClick={onExportTrackChanges}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-700 bg-cyan-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-800"
          >
            <FiDownload />
            导出 Word 修订批注版 (.docx)
          </button>
        ) : null}
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="max-h-[460px] space-y-2.5 overflow-y-auto rounded-xl border border-stone-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900/50">
          <h4 className="text-xs font-medium text-stone-500 dark:text-slate-400">原文条款（{clauses.length} 段）</h4>
          {clauses.map((clause) => {
            const highlighted = activeAnchorId === clause.id;
            return (
              <article
                key={clause.id}
                data-testid={`clause-anchor-${clause.id}`}
                data-highlighted={highlighted ? 'true' : 'false'}
                className={`rounded-lg border p-3 text-xs leading-6 transition-colors ${
                  highlighted
                    ? 'border-amber-400 bg-amber-50/80 ring-2 ring-amber-300/60 dark:border-amber-600 dark:bg-amber-950/30'
                    : 'border-stone-200/70 bg-stone-50/50 dark:border-slate-700/60 dark:bg-slate-800/40'
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium text-stone-600 dark:text-slate-300">
                  <span>{clause.label}</span>
                  {clause.locator ? <span className="font-mono text-[10px] text-stone-400">{clause.locator}</span> : null}
                </div>
                <p className="whitespace-pre-wrap text-stone-800 dark:text-slate-200">{clause.text}</p>
              </article>
            );
          })}
        </div>

        <div className="max-h-[460px] space-y-2.5 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50/50 p-4 dark:border-slate-700 dark:bg-slate-900/30">
          <h4 className="text-xs font-medium text-stone-500 dark:text-slate-400">审阅意见与修订建议（{findings.length} 项）</h4>
          {findings.map((finding) => (
            <article
              key={finding.id}
              data-testid={`review-finding-${finding.id}`}
              className="space-y-2 rounded-lg border border-stone-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900/70"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-stone-900 dark:text-slate-100">{finding.title}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${SEVERITY_BADGE[finding.severity]}`}>
                  {finding.severity === 'high' ? '高风险' : finding.severity === 'medium' ? '中风险' : '提示'}
                </span>
              </div>
              {finding.beforeText ? (
                <p className="rounded bg-rose-50/70 px-2 py-1 text-[11px] text-rose-700 line-through dark:bg-rose-950/30 dark:text-rose-300">
                  {finding.beforeText}
                </p>
              ) : null}
              {finding.afterText ? (
                <p className="rounded bg-emerald-50/70 px-2 py-1 text-[11px] text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
                  {finding.afterText}
                </p>
              ) : null}
              <p className="text-[11px] leading-5 text-stone-600 dark:text-slate-300">{finding.comment}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => focusAnchor(finding.anchorId)}
                  className="inline-flex items-center gap-1 rounded border border-stone-300 px-2 py-1 text-[11px] text-stone-700 hover:bg-stone-100 dark:border-slate-600 dark:text-slate-200"
                >
                  <FiMapPin size={12} />
                  定位原文
                </button>
                {onDecide ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onDecide(finding.id, 'accepted')}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] ${
                        finding.decision === 'accepted'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-stone-300 text-stone-700 hover:bg-emerald-50 dark:border-slate-600 dark:text-slate-200'
                      }`}
                    >
                      <FiCheck size={12} />
                      采纳
                    </button>
                    <button
                      type="button"
                      onClick={() => onDecide(finding.id, 'rejected')}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] ${
                        finding.decision === 'rejected'
                          ? 'border-rose-600 bg-rose-600 text-white'
                          : 'border-stone-300 text-stone-700 hover:bg-rose-50 dark:border-slate-600 dark:text-slate-200'
                      }`}
                    >
                      <FiX size={12} />
                      拒绝
                    </button>
                  </>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};
