import React, { useEffect, useMemo, useState } from 'react';
import { buildEvidenceGraph } from '../evidenceGraph/graph';
import { researchBundlesFromRuntime } from '../evidenceGraph/runtime';
import { useEvidenceStore } from '../evidenceGraph/store';
import type { EvidenceBundle } from '../evidenceGraph/types';
import { useMatterStore } from '../matters/store';
import { useRedlineReviewStore } from '../redline/reviewStore';
import type { RuntimeSnapshot } from '../runtime/api';
import { executeReviewAction, markReviewItemsRead } from './actions';
import { aggregateReviewItems, filterReviewItems } from './aggregate';
import { collectProfessionalBusinessIssues, groupProfessionalBusinessIssues } from './professionalIssues';
import { ProfessionalSourceRefs } from '../packs/ProfessionalSourceRefs';
import { reviewAuditToMarkdown } from './audit';
import { useReviewAuditStore, verifyReviewAuditLog } from './auditStore';
import { useReviewCenterStore } from './reviewStore';
import {
  REVIEW_ITEM_TYPE_LABELS,
  REVIEW_SEVERITY_LABELS,
  REVIEW_STATUS_LABELS,
  isReviewItemPending,
  type RedlineReportInput,
  type ReviewActionId,
  type ReviewCenterAPI,
  type ReviewItem,
  type ReviewItemType,
  type ReviewSeverity,
} from './types';

export interface ReviewCenterPanelProps {
  /** Injectable for tests/embedders; defaults to the existing Electron Runtime API. */
  api?: ReviewCenterAPI;
  /** Controlled current matter. Omit to use the persisted active matter. */
  matterId?: string;
  /**
   * Existing RedlinePanel keeps its current report local, so the host passes the
   * reports to review here. Bare reports are unscoped unless wrapped with matterId.
   */
  redlineReports?: readonly RedlineReportInput[];
  /** Extra bundles are merged read-only with the Evidence store and runtime research. */
  evidenceBundles?: readonly EvidenceBundle[];
  /** Optional MCP approval-id to matter-id metadata absent from RuntimeSnapshot. */
  mcpMatterIds?: Readonly<Record<string, string>>;
  /** Controlled runtime snapshot; otherwise this panel subscribes to runtime changes. */
  runtimeSnapshot?: RuntimeSnapshot | null;
  /** Alias for runtimeSnapshot for host convenience. */
  runtime?: RuntimeSnapshot | null;
  /** Optional exact host review gate to reveal and scroll into view. */
  focusReview?: { taskId: string; reviewId: string } | null;
}

const emptyRuntime: RuntimeSnapshot = { tasks: [], schedules: [], connections: [] };
const inputClass = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs text-stone-800 focus:border-cyan-500 focus:outline-none disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const buttonClass = 'inline-flex items-center justify-center rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-800';
const severityClass: Record<ReviewSeverity, string> = {
  critical: 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200',
  high: 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200',
  medium: 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200',
  low: 'bg-stone-100 text-stone-600 dark:bg-slate-800 dark:text-slate-300',
};

function dateText(value: number): string {
  return value > 0 ? new Date(value).toLocaleString('zh-CN') : '来源未提供时间';
}

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export const ReviewCenterPanel: React.FC<ReviewCenterPanelProps> = ({
  api: providedApi,
  matterId,
  redlineReports = [],
  evidenceBundles: suppliedBundles = [],
  mcpMatterIds,
  runtimeSnapshot,
  runtime: runtimeAlias,
  focusReview = null,
}) => {
  const api = providedApi ?? window.electron as unknown as ReviewCenterAPI;
  const activeMatterId = useMatterStore((state) => state.activeMatterId);
  const matters = useMatterStore((state) => state.matters);
  const currentMatterId = matterId ?? activeMatterId ?? undefined;
  const currentMatter = matters.find((matter) => matter.id === currentMatterId);
  const redlineDecisions = useRedlineReviewStore((state) => state.decisions);
  const evidenceDecisions = useReviewCenterStore((state) => state.evidenceDecisions);
  const readReceipts = useReviewCenterStore((state) => state.readReceipts);
  const storedBundles = useEvidenceStore((state) => state.bundles);
  const auditEntries = useReviewAuditStore((state) => state.entries);

  const suppliedRuntime = runtimeSnapshot !== undefined ? runtimeSnapshot : runtimeAlias;
  const controlledRuntime = suppliedRuntime !== undefined;
  const [fetchedRuntime, setFetchedRuntime] = useState<RuntimeSnapshot>(emptyRuntime);
  const [scope, setScope] = useState<'current' | 'all'>('current');
  const [type, setType] = useState<ReviewItemType | 'all'>('all');
  const [severity, setSeverity] = useState<ReviewSeverity | 'all'>('all');
  const [pendingOnly, setPendingOnly] = useState(true);
  const [tab, setTab] = useState<'items' | 'audit'>('items');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [batchReason, setBatchReason] = useState('');
  const [busyId, setBusyId] = useState('');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (controlledRuntime) return;
    let mounted = true;
    void api.runtimeGetState().then((snapshot) => {
      if (mounted) setFetchedRuntime(snapshot);
    }).catch((reason) => {
      if (mounted) setError(errorText(reason));
    });
    const unsubscribe = api.onRuntimeChanged((snapshot) => {
      if (mounted) setFetchedRuntime(snapshot);
    });
    return () => { mounted = false; unsubscribe(); };
  }, [api, controlledRuntime]);

  const runtime = suppliedRuntime !== undefined ? suppliedRuntime : fetchedRuntime;
  const runtimeBundles = useMemo(() => researchBundlesFromRuntime(runtime), [runtime]);
  const allBundles = useMemo(() => [...new Map(
    [...storedBundles, ...suppliedBundles, ...runtimeBundles].map((bundle) => [bundle.id, bundle]),
  ).values()], [storedBundles, suppliedBundles, runtimeBundles]);
  const evidenceGraph = useMemo(() => buildEvidenceGraph(allBundles), [allBundles]);
  const items = useMemo(() => aggregateReviewItems({
    runtime,
    redlineReports,
    redlineDecisions,
    evidenceGraph,
    evidenceBundles: allBundles,
    evidenceDecisions,
    readReceipts,
    matters,
    mcpMatterIds,
  }), [
    runtime,
    redlineReports,
    redlineDecisions,
    evidenceGraph,
    allBundles,
    evidenceDecisions,
    readReceipts,
    matters,
    mcpMatterIds,
  ]);
  const visibleItems = useMemo(() => filterReviewItems(items, {
    matterId: scope === 'current' ? currentMatterId ?? null : null,
    type,
    severity,
    pendingOnly,
  }), [items, scope, currentMatterId, type, severity, pendingOnly]);
  const businessIssues = useMemo(() => collectProfessionalBusinessIssues(runtime?.tasks ?? []), [runtime?.tasks]);
  const visibleBusinessIssues = useMemo(() => businessIssues.filter((item) => {
    if (scope === 'current' && currentMatterId && item.matterId !== currentMatterId) return false;
    if (type !== 'all' && type !== 'professional-pack') return false;
    if (severity !== 'all') {
      const itemSeverity = item.issue.resolution === 'revise' ? 'revise'
        : item.issue.severity === 'error' ? 'high' : item.issue.severity === 'warning' ? 'medium'
          : item.issue.severity === 'info' ? 'low' : 'unknown';
      if (severity === 'high' && itemSeverity !== 'high' && itemSeverity !== 'revise') return false;
      if (severity === 'medium' && itemSeverity !== 'medium') return false;
      if (severity === 'low' && itemSeverity !== 'low' && itemSeverity !== 'unknown') return false;
      if (severity === 'critical' && itemSeverity !== 'revise') return false;
    }
    return !pendingOnly || item.pending;
  }), [businessIssues, scope, currentMatterId, type, severity, pendingOnly]);
  const businessGroups = useMemo(() => groupProfessionalBusinessIssues(visibleBusinessIssues), [visibleBusinessIssues]);
  const focusedItemId = focusReview
    ? `professional-pack:${encodeURIComponent(focusReview.taskId)}:${encodeURIComponent(focusReview.reviewId)}` : '';
  const selectedItems = visibleItems.filter((item) => selected.has(item.id) && item.readAt === undefined);
  const pendingCount = items.filter(isReviewItemPending).length;
  const auditVerification = verifyReviewAuditLog(auditEntries);

  useEffect(() => {
    if (!focusedItemId) return;
    setTab('items');
    setScope('all');
    setType('professional-pack');
    setSeverity('all');
    setPendingOnly(false);
  }, [focusedItemId]);

  useEffect(() => {
    if (!focusedItemId || !visibleItems.some((item) => item.id === focusedItemId)) return;
    const element = document.getElementById(`review-item-${focusedItemId}`);
    element?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [focusedItemId, visibleItems]);

  const refreshRuntime = async (): Promise<void> => {
    if (controlledRuntime) return;
    setFetchedRuntime(await api.runtimeGetState());
  };

  const runAction = async (item: ReviewItem, action: ReviewActionId): Promise<void> => {
    if (busyId) return;
    const reason = reasons[item.id]?.trim() ?? '';
    setBusyId(`${item.id}:${action}`);
    setError('');
    setNotice('');
    try {
      const result = await executeReviewAction(item, action, reason, { api });
      if (item.source.kind === 'runtime' || item.source.kind === 'event-action' || item.source.kind === 'mcp' || item.source.kind === 'legal-intake' || item.source.kind === 'professional-pack') {
        await refreshRuntime();
      }
      if (result.after.status === 'failed') setError(result.after.detail || '操作已记录，但来源返回失败');
      else setNotice(`${item.title}：${item.actions.find((candidate) => candidate.id === action)?.label ?? action}已记录`);
      if (action === 'mark-read') {
        setSelected((current) => {
          const next = new Set(current);
          next.delete(item.id);
          return next;
        });
      }
    } catch (reasonValue) {
      setError(errorText(reasonValue));
    } finally {
      setBusyId('');
    }
  };

  const markSelectedRead = async (): Promise<void> => {
    if (busyId || !selectedItems.length) return;
    setBusyId('batch-read');
    setError('');
    setNotice('');
    try {
      const results = await markReviewItemsRead(selectedItems, batchReason, { api });
      setSelected(new Set());
      setNotice(`已写入 ${results.length} 条阅读回执；未执行任何批准、重试或来源状态修改`);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusyId('');
    }
  };

  const exportAudit = async (): Promise<void> => {
    setExporting(true);
    setError('');
    setNotice('');
    try {
      const response = await window.electron.saveTextFile({
        defaultName: 'review-center-audit.md',
        content: reviewAuditToMarkdown(auditEntries),
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (response.ok && response.path) setNotice(`审计 Markdown 已导出：${response.path}`);
      else if (!response.ok && response.error) setError(response.error);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setExporting(false);
    }
  };

  const toggleSelected = (itemId: string): void => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  return (
    <section className="space-y-4 text-stone-800 dark:text-slate-200" aria-label="统一复核与审批中心" data-testid="review-center-panel">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">统一复核与审批中心</h2>
          <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">聚合真实待办与来源后果。阅读不等于处理，人工复核不等于证据问题已解决。</p>
        </div>
        <button type="button" className={buttonClass} disabled={exporting} onClick={() => void exportAudit()}>{exporting ? '导出中…' : '导出审计 Markdown'}</button>
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-slate-900/60"><p className="text-lg font-semibold">{items.length}</p><p className="text-[10px] text-stone-500">当前聚合</p></div>
        <div className="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/20"><p className="text-lg font-semibold">{pendingCount}</p><p className="text-[10px] text-stone-500">全部待办</p></div>
        <div className="rounded-xl bg-sky-50 p-3 dark:bg-sky-950/20"><p className="text-lg font-semibold">{visibleItems.length}</p><p className="text-[10px] text-stone-500">筛选结果</p></div>
        <div className="rounded-xl bg-stone-50 p-3 dark:bg-slate-900/60"><p className="text-lg font-semibold">{auditEntries.length}</p><p className="text-[10px] text-stone-500">独立审计记录</p></div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 dark:border-slate-700">
        <button type="button" aria-pressed={tab === 'items'} className={`border-b-2 px-3 py-2 text-xs ${tab === 'items' ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : 'border-transparent text-stone-500'}`} onClick={() => setTab('items')}>复核列表</button>
        <button type="button" aria-pressed={tab === 'audit'} className={`border-b-2 px-3 py-2 text-xs ${tab === 'audit' ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300' : 'border-transparent text-stone-500'}`} onClick={() => setTab('audit')}>审计日志 ({auditEntries.length})</button>
      </div>

      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}
      {!auditVerification.ok ? <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">审计完整性异常：第 {auditVerification.index + 1} 条{auditVerification.error}。已禁止继续追加，请导出原始日志排查。</p> : null}

      {tab === 'items' ? <>
        <section className="grid gap-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700 sm:grid-cols-2 lg:grid-cols-4" aria-label="复核筛选">
          <label className="text-[11px] text-stone-500">事项范围
            <select aria-label="事项范围" className={`${inputClass} mt-1 w-full`} value={scope} onChange={(event) => setScope(event.target.value as 'current' | 'all')}>
              <option value="current">当前事项{currentMatter ? `：${currentMatter.title}` : currentMatterId ? `：${currentMatterId}` : '（未选择时显示全部）'}</option>
              <option value="all">全部事项（含未关联）</option>
            </select>
          </label>
          <label className="text-[11px] text-stone-500">类型
            <select aria-label="类型筛选" className={`${inputClass} mt-1 w-full`} value={type} onChange={(event) => setType(event.target.value as ReviewItemType | 'all')}>
              <option value="all">全部类型</option>
              {Object.entries(REVIEW_ITEM_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-stone-500">严重度
            <select aria-label="严重度筛选" className={`${inputClass} mt-1 w-full`} value={severity} onChange={(event) => setSeverity(event.target.value as ReviewSeverity | 'all')}>
              <option value="all">全部严重度</option>
              {Object.entries(REVIEW_SEVERITY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="flex items-end gap-2 pb-2 text-xs"><input type="checkbox" aria-label="只看待办" checked={pendingOnly} onChange={(event) => setPendingOnly(event.target.checked)} />只看待办（已阅读仍是待办）</label>
        </section>

        <section className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-900/60 dark:bg-sky-950/20" aria-label="批量阅读回执">
          <p className="text-xs font-medium">批量仅允许“标记为已阅读”</p>
          <p className="text-[11px] text-stone-500 dark:text-slate-400">不会批量批准、重试、取消、接受红线或标记人工复核。每条阅读回执仍独立写入审计。</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass} onClick={() => setSelected(new Set(visibleItems.filter((item) => item.readAt === undefined).map((item) => item.id)))}>选择当前未读</button>
            <button type="button" className={buttonClass} onClick={() => setSelected(new Set())}>清除选择</button>
            <input aria-label="批量已阅读理由" className={`${inputClass} min-w-56 flex-1`} value={batchReason} placeholder="批量已阅读理由（必填）" onChange={(event) => setBatchReason(event.target.value)} />
            <button type="button" className={buttonClass} disabled={Boolean(busyId) || !selectedItems.length || !batchReason.trim()} onClick={() => void markSelectedRead()}>{busyId === 'batch-read' ? '正在记录…' : `批量标记为已阅读 (${selectedItems.length})`}</button>
          </div>
        </section>

        <div className="space-y-3" aria-live="polite">
          {visibleItems.map((item) => <article key={item.id} id={`review-item-${item.id}`} className={`rounded-xl border bg-white p-3 dark:bg-slate-900/40 ${item.id === focusedItemId ? 'border-cyan-500 ring-2 ring-cyan-200 dark:border-cyan-500 dark:ring-cyan-900' : 'border-stone-200 dark:border-slate-700'}`} data-testid={`review-item-${item.id}`} data-focused={item.id === focusedItemId ? 'true' : undefined}>
            <div className="flex flex-wrap items-start gap-2">
              <input type="checkbox" className="mt-1" aria-label={`选择复核项 ${item.id}`} checked={selected.has(item.id)} disabled={item.readAt !== undefined} onChange={() => toggleSelected(item.id)} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] ${severityClass[item.severity]}`}>{REVIEW_SEVERITY_LABELS[item.severity]}</span>
                  <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-600 dark:bg-slate-800 dark:text-slate-300">{REVIEW_ITEM_TYPE_LABELS[item.type]}</span>
                  <span className="text-[10px] text-stone-500">{REVIEW_STATUS_LABELS[item.status]}</span>
                  {item.readAt !== undefined ? <span className="text-[10px] text-sky-600 dark:text-sky-300">已阅读 · {dateText(item.readAt)}</span> : null}
                </div>
                <h3 className="mt-2 break-words text-sm font-medium">{item.title}</h3>
                <p className="mt-1 break-all text-[11px] text-stone-500 dark:text-slate-400">来源：{item.source.label} · {item.source.id}</p>
                <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">事项：{item.matter.title} · 创建：{dateText(item.createdAt)}</p>
              </div>
            </div>
            {item.detail ? <pre className="mt-3 max-h-44 overflow-auto whitespace-pre-wrap rounded-lg bg-stone-50 p-2 text-[11px] text-stone-600 dark:bg-slate-950/50 dark:text-slate-300">{item.detail}</pre> : null}
            <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">明确后果：{item.consequence}</p>
            {item.actions.some((action) => action.id !== 'mark-read') ? <div className="mt-2 space-y-1 text-[10px] text-stone-500 dark:text-slate-400">{item.actions.filter((action) => action.id !== 'mark-read').map((action) => <p key={action.id}>{action.label}：{action.consequence}</p>)}</div> : null}
            {item.actions.length ? <div className="mt-3 space-y-2">
              <input aria-label={`操作理由 ${item.id}`} className={`${inputClass} w-full`} value={reasons[item.id] ?? ''} placeholder="操作理由（必填，将写入独立审计）" onChange={(event) => setReasons((current) => ({ ...current, [item.id]: event.target.value }))} />
              <div className="flex flex-wrap gap-2">{item.actions.map((action) => <button key={action.id} type="button" aria-label={`${action.label} ${item.id}`} title={action.consequence} className={`${buttonClass} ${action.kind !== 'read' ? 'border-amber-400 text-amber-800 dark:border-amber-700 dark:text-amber-200' : ''}`} disabled={Boolean(busyId) || !(reasons[item.id] ?? '').trim()} onClick={() => void runAction(item, action.id)}>{busyId === `${item.id}:${action.id}` ? '正在执行…' : action.label}</button>)}</div>
            </div> : <p className="mt-3 text-[11px] text-emerald-600">已记录人工复核；原始问题仍保留，无进一步自动解决操作。</p>}
          </article>)}
          {!visibleItems.length ? <div className="rounded-xl border border-dashed border-stone-300 p-8 text-center text-xs text-stone-500 dark:border-slate-700 dark:text-slate-400">当前筛选没有复核项。未关联事项仅在“全部事项”范围显示；切换只看待办可查看人工已复核记录。</div> : null}
        </div>
        {businessGroups.length ? <section className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700" aria-label="职业业务问题只读聚合">
          <div>
            <h3 className="text-sm font-semibold">职业业务问题（只读）</h3>
            <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">按 lineage 和当前 revision 去重。这里只定位问题，不批准、不驳回、不标记解决；真正决定仍回到原任务。</p>
          </div>
          {businessGroups.map((group) => <details key={group.key} open={group.key === 'revise' || group.key === 'high'} className="space-y-2">
            <summary className="cursor-pointer text-xs font-medium">{group.label}（{group.issues.length}）</summary>
            <div className="space-y-2 pt-2">{group.issues.map((item) => <article key={item.id} className="rounded-lg border border-stone-200 p-2.5 text-xs dark:border-slate-700" data-testid={`professional-business-issue-${item.id}`}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-600 dark:bg-slate-800 dark:text-slate-300">{item.packId} · revision {item.revision}</span>
                {item.issue.code ? <span className="text-[10px] text-stone-500">{item.issue.code}</span> : null}
                <span className={`text-[10px] ${item.pending ? 'text-amber-700 dark:text-amber-300' : 'text-stone-500'}`}>{item.current ? item.pending ? '当前待处理' : '当前记录' : '历史 revision'}</span>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words">{item.issue.message}</p>
              <p className="mt-1 break-all text-[10px] text-stone-400">{item.issue.id}{item.issue.fingerprint ? ` · ${item.issue.fingerprint}` : ' · 未提供指纹'}</p>
              <ProfessionalSourceRefs refs={item.issue.sourceRefs} onOpenTask={() => {
                window.dispatchEvent(new CustomEvent('myagent-open-agent-tab', { detail: { tab: 'signed-pack', packId: item.packId, taskId: item.taskId } }));
              }} />
              <button type="button" className={`${buttonClass} mt-2`} onClick={() => {
                window.dispatchEvent(new CustomEvent('myagent-open-agent-tab', { detail: { tab: 'signed-pack', packId: item.packId, taskId: item.taskId } }));
              }}>打开任务 {item.issue.id}</button>
            </article>)}</div>
          </details>)}
        </section> : null}
      </> : <section className="space-y-3" aria-label="独立审计日志">
        <div className="rounded-xl border border-stone-200 p-3 text-xs dark:border-slate-700">
          <p>仅追加存储 · 操作者 local-user · 记录理由与前后状态 · 无编辑、删除或清空入口</p>
          <p className={`mt-1 ${auditVerification.ok ? 'text-emerald-600' : 'text-rose-600'}`}>完整性校验：{auditVerification.ok ? '通过' : '失败'}</p>
        </div>
        {[...auditEntries].reverse().map((entry) => <article key={entry.id} className="rounded-xl border border-stone-200 p-3 text-xs dark:border-slate-700" data-testid={`audit-entry-${entry.id}`}>
          <div className="flex flex-wrap justify-between gap-2"><h3 className="font-medium">#{entry.sequence} {entry.itemTitle}</h3><span className={entry.outcome === 'success' ? 'text-emerald-600' : 'text-rose-600'}>{entry.outcome === 'success' ? '成功' : '失败'} · {entry.action}</span></div>
          <p className="mt-2 text-stone-500">{new Date(entry.at).toLocaleString('zh-CN')} · {entry.actor} · {entry.itemType} · {entry.matterId ?? '未关联事项'}</p>
          <p className="mt-2 whitespace-pre-wrap">理由：{entry.reason}</p>
          <div className="mt-2 grid gap-2 lg:grid-cols-2"><pre className="overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2 text-[10px] dark:bg-slate-950/50">前状态：{JSON.stringify(entry.before, null, 2)}</pre><pre className="overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2 text-[10px] dark:bg-slate-950/50">后状态：{JSON.stringify(entry.after, null, 2)}</pre></div>
          {entry.error ? <p className="mt-2 text-rose-600">{entry.error}</p> : null}
          <p className="mt-2 break-all text-[10px] text-stone-400">审计 {entry.id} · 摘要 {entry.integrity}</p>
        </article>)}
        {!auditEntries.length ? <p className="rounded-xl border border-dashed border-stone-300 p-8 text-center text-xs text-stone-500 dark:border-slate-700">尚无审计记录。</p> : null}
      </section>}
    </section>
  );
};

export default ReviewCenterPanel;
