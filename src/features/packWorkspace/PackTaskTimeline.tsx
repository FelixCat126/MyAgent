import React from 'react';
import { FiCheck, FiClock, FiGitBranch, FiShield } from 'react-icons/fi';
import type { PackUiAction } from '../packs/types';
import { professionalPackPendingReview } from '../packs/taskProjection';
import type { ProfessionalPackTimelineNode } from './professionalPackTaskProjection';
import { professionalPackOperationUnavailableReason, professionalPackPublicPublications } from './professionalPackTaskProjection';

const OPERATION_LABELS = {
  run: '完整运行',
  revise: '创建修订',
  review: '人工复核',
  deliver: '真实交付',
} as const;

const buttonClass = 'inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] text-stone-700 hover:bg-stone-50 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700';

export const PackTaskTimeline: React.FC<{
  nodes: ProfessionalPackTimelineNode[];
  selectedTaskId?: string;
  actions: PackUiAction[];
  onSelectTask: (taskId: string) => void;
  onNavigateAction: (action: PackUiAction) => void;
  onOpenReview: (taskId: string, reviewId: string) => void;
}> = ({ nodes, selectedTaskId, actions, onSelectTask, onNavigateAction, onOpenReview }) => {
  if (!nodes.length) return null;
  const selected = nodes.find((node) => node.taskId === selectedTaskId) ?? nodes.at(-1);
  if (!selected) return null;
  const pendingReview = professionalPackPendingReview(selected.task);
  const publications = professionalPackPublicPublications(selected.task);
  const subsequentActions = actions.filter((action) => action.operation !== 'run'
    && !professionalPackOperationUnavailableReason(selected.task, action.operation));
  return <section className="rounded-xl border border-stone-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/30" aria-label="职业任务时间线" data-testid="pack-task-timeline">
    <div className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-slate-100"><FiGitBranch className="text-cyan-700 dark:text-cyan-400" /><h3>任务时间线</h3><span className="font-normal text-stone-500 dark:text-slate-400">每一步保留真实任务、版本和复核状态</span></div>
    <ol className="mt-3 flex gap-2 overflow-x-auto pb-1">
      {nodes.map((node) => {
        const selectedNode = node.taskId === selected.taskId;
        return <li key={node.taskId} className="min-w-36 flex-1">
          <button
            type="button"
            aria-pressed={selectedNode}
            className={`h-full w-full rounded-lg border p-2 text-left text-[11px] ${selectedNode ? 'border-cyan-700 bg-cyan-50 text-cyan-900 dark:border-cyan-600 dark:bg-cyan-950/40 dark:text-cyan-100' : 'border-stone-200 bg-stone-50 text-stone-600 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300'}`}
            onClick={() => onSelectTask(node.taskId)}
          >
            <span className="flex items-center gap-1 font-medium">{node.status === 'completed' ? <FiCheck /> : <FiClock />}{node.preflight ? '受理预检' : node.operation ? OPERATION_LABELS[node.operation] : '历史任务'}</span>
            <span className="mt-1 block">revision {node.revision || '—'} · {node.status}</span>
            <span className="mt-1 block break-all text-[10px] opacity-70">v{node.task.origin?.version ?? '未知'} · {node.executionId ?? '未提供执行 ID'}</span>
          </button>
        </li>;
      })}
    </ol>
    {selected.preflight ? <p className="mt-2 rounded-lg bg-sky-50 p-2 text-[11px] text-sky-800 dark:bg-sky-950/30 dark:text-sky-200" role="note">当前是受理预检，不是完整业务结果。请在来源视图核对后明确启动完整运行；不能从这里直接复核、修订或交付。</p> : null}
    {pendingReview ? <button type="button" className={`${buttonClass} mt-2 border-amber-400 text-amber-800 dark:border-amber-700 dark:text-amber-200`} onClick={() => onOpenReview(selected.taskId, pendingReview.reviewId)}><FiShield />打开当前宿主复核门</button> : null}
    {subsequentActions.length ? <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-2 dark:border-slate-800">
      <span className="text-[11px] text-stone-500 dark:text-slate-400">下一步（仅切换视图，不自动执行）</span>
      {subsequentActions.map((action) => <button key={action.id} type="button" className={buttonClass} onClick={() => onNavigateAction(action)}>{action.operation === 'deliver' ? publications.length ? '再交付导航：' : '交付导航：' : '下一步导航：'}{action.label}</button>)}
    </div> : null}
    {subsequentActions.some((action) => action.operation === 'deliver') ? <p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">再交付只切换到原签名 deliver 视图；用户确认后才生成新 generation，旧成果和原 origin 不覆盖。</p> : null}
  </section>;
};

export default PackTaskTimeline;
