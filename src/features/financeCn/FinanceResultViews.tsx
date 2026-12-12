import React, { useState } from 'react';
import type { RuntimeTask } from '../runtime/api';
import {
  financeDeliveryRun,
  financeExceptionId,
  financeReconciliationReview,
  financeReconciliationRevise,
  type FinanceDeliveryRecord,
  type FinanceReconciliationResult,
} from './api';
import {
  FINANCE_UI,
  SOURCE_FIELDS,
  SOURCE_LABELS,
  errorText,
  formatTime,
  type SourceDraft,
  type SourceField,
} from './financeWorkspaceHelpers';

const { inputClass, buttonClass, primaryButtonClass } = FINANCE_UI;

export interface SourceCardProps {
  source: SourceDraft;
  disabled: boolean;
  onChange: (patch: Partial<SourceDraft>) => void;
  onChoose: () => void;
}

export function SourceCard({ source, disabled, onChange, onChoose }: SourceCardProps): React.JSX.Element {
  const label = SOURCE_LABELS[source.kind];
  const fields = SOURCE_FIELDS[source.kind];
  const renderMappingInput = (field: SourceField): React.JSX.Element => (
    <label className="block text-[11px] text-stone-600 dark:text-slate-400" key={field.key}>
      {label} {field.label}{field.required ? <span className="text-rose-600"> *</span> : null}
      <input
        aria-label={`${label} ${field.label}`}
        className={`${inputClass} mt-1`}
        value={source.columns[field.key] ?? ''}
        placeholder={field.placeholder}
        onChange={(event) => onChange({ columns: { ...source.columns, [field.key]: event.target.value } })}
      />
    </label>
  );
  return (
    <section className="rounded-lg border border-stone-200 p-3 dark:border-slate-700" aria-label={`${label}来源设置`}>
      <div className="flex items-center justify-between gap-2">
        <h5 className="text-xs font-semibold text-stone-800 dark:text-slate-100">{label}</h5>
        <button type="button" className={buttonClass} onClick={onChoose} disabled={disabled}>选择{label}文件</button>
      </div>
      <p className="mt-2 break-all text-[11px] text-stone-500 dark:text-slate-400" title={source.path}>
        {source.path || '未选择本地 XLSX/CSV 文件'}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-[11px] text-stone-600 dark:text-slate-400">
          {label} Sheet<span className="text-rose-600"> *</span>
          <input aria-label={`${label} Sheet`} className={`${inputClass} mt-1`} value={source.sheet} placeholder="Sheet1；CSV 填 CSV" onChange={(event) => onChange({ sheet: event.target.value })} />
        </label>
        <label className="text-[11px] text-stone-600 dark:text-slate-400">
          {label} 范围<span className="text-rose-600"> *</span>
          <input aria-label={`${label} 范围`} className={`${inputClass} mt-1 font-mono`} value={source.range} placeholder="A1:H1000" onChange={(event) => onChange({ range: event.target.value })} />
        </label>
      </div>
      <label className="mt-2 flex items-center gap-2 text-[11px] text-stone-600 dark:text-slate-400">
        <input type="checkbox" aria-label={`${label} 首行为表头`} checked={source.hasHeader} onChange={(event) => onChange({ hasHeader: event.target.checked })} />
        {label} 首行为表头
      </label>
      <div className="mt-3 space-y-2">{fields.filter((field) => field.required).map(renderMappingInput)}</div>
      <details className="mt-3 text-[11px]">
        <summary className="cursor-pointer text-stone-500 dark:text-slate-400">更多{label}列映射（可选）</summary>
        <div className="mt-2 space-y-2">{fields.filter((field) => !field.required).map(renderMappingInput)}</div>
      </details>
      <div className="mt-3 border-t border-stone-100 pt-3 dark:border-slate-800">
        <label className="block text-[11px] text-stone-600 dark:text-slate-400">
          {label} 方向方式
          <select aria-label={`${label} 方向方式`} className={`${inputClass} mt-1`} value={source.directionMode} onChange={(event) => onChange({ directionMode: event.target.value as SourceDraft['directionMode'] })}>
            <option value="fixed">整表固定方向</option>
            <option value="column">逐行读取方向列</option>
          </select>
        </label>
        {source.directionMode === 'fixed' ? (
          <label className="mt-2 block text-[11px] text-stone-600 dark:text-slate-400">
            {label} 固定方向<span className="text-rose-600"> *</span>
            <select aria-label={`${label} 固定方向`} className={`${inputClass} mt-1`} value={source.fixedDirection} onChange={(event) => onChange({ fixedDirection: event.target.value as SourceDraft['fixedDirection'] })}>
              <option value="">请选择，不做方向猜测</option>
              <option value="debit">借 / 支出</option>
              <option value="credit">贷 / 收入</option>
            </select>
          </label>
        ) : (
          <label className="mt-2 block text-[11px] text-stone-600 dark:text-slate-400">
            {label} 方向列<span className="text-rose-600"> *</span>
            <input aria-label={`${label} 方向列`} className={`${inputClass} mt-1`} value={source.columns.direction ?? ''} placeholder="Excel 列字母，例如：F" onChange={(event) => onChange({ columns: { ...source.columns, direction: event.target.value } })} />
          </label>
        )}
      </div>
    </section>
  );
}

interface AllocationDraft {
  groupId: string;
  invoiceId: string;
  bankTransactionId: string;
  amount: string;
}

const emptyAllocation = (): AllocationDraft => ({ groupId: '', invoiceId: '', bankTransactionId: '', amount: '' });

export interface FinanceResultViewProps {
  task: RuntimeTask;
  result: FinanceReconciliationResult;
  deliveries: FinanceDeliveryRecord[];
  active: boolean;
  onTaskSelected: (taskId: string) => void;
  onRuntimeRefresh: () => Promise<void>;
}

export function FinanceResultView({ task, result, deliveries, active, onTaskSelected, onRuntimeRefresh }: FinanceResultViewProps): React.JSX.Element {
  const [busy, setBusy] = useState('');
  const [opening, setOpening] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reviewIds, setReviewIds] = useState<string[]>([]);
  const [decision, setDecision] = useState<'reviewed' | 'rejected'>('reviewed');
  const [reviewReason, setReviewReason] = useState('');
  const [allocations, setAllocations] = useState<AllocationDraft[]>([emptyAllocation()]);
  const [revisionReason, setRevisionReason] = useState('');
  const reconciliation = result.reconciliation;
  const summary = reconciliation.summary;
  const actionsDisabled = !active || Boolean(busy);
  const decisions = new Map(result.reviewDecisions.map((item) => [item.exceptionId, item]));

  const execute = async (key: string, action: () => Promise<void>): Promise<void> => {
    setBusy(key);
    setError('');
    setNotice('');
    try { await action(); } catch (reason) { setError(errorText(reason)); }
    finally { setBusy(''); }
  };

  const deliver = (): Promise<void> => execute('delivery', async () => {
    if (!active) throw new Error('finance-cn 未启用，不能新建交付任务');
    const response = await financeDeliveryRun({ taskId: task.id });
    if (!response.ok) throw new Error(response.error);
    setNotice(`交付任务已提交：${response.taskId}。完成后会在此版本显示四类文件。`);
    await onRuntimeRefresh();
  });

  const review = (): Promise<void> => execute('review', async () => {
    if (!active) throw new Error('finance-cn 未启用，不能提交复核');
    if (!reviewIds.length) throw new Error('请至少选择一项异常进行复核');
    if (!reviewReason.trim()) throw new Error('请填写复核理由');
    const response = await financeReconciliationReview({
      taskId: task.id,
      exceptionIds: reviewIds,
      decision,
      reason: reviewReason.trim(),
    });
    if (!response.ok) throw new Error(response.error);
    setNotice(`已提交 ${reviewIds.length} 项异常的人工复核决定。`);
    setReviewIds([]);
    setReviewReason('');
    await onRuntimeRefresh();
  });

  const revise = (): Promise<void> => execute('revision', async () => {
    if (!active) throw new Error('finance-cn 未启用，不能创建修订');
    if (!revisionReason.trim()) throw new Error('请填写人工分摊修订理由');
    if (!allocations.length) throw new Error('请至少添加一行人工分摊');
    const manualAllocations = allocations.map((item, index) => {
      const groupId = item.groupId.trim();
      const invoiceId = item.invoiceId.trim();
      const bankTransactionId = item.bankTransactionId.trim();
      const amount = item.amount.trim();
      if (!groupId || !invoiceId || !bankTransactionId || !amount) {
        throw new Error(`第 ${index + 1} 行人工分摊信息不完整`);
      }
      return { groupId, invoiceId, bankTransactionId, amount, reason: revisionReason.trim() };
    });
    const response = await financeReconciliationRevise({ taskId: task.id, manualAllocations });
    if (!response.ok) throw new Error(response.error);
    setNotice(`人工分摊修订已提交：${response.taskId}。原版本保持不变。`);
    setAllocations([emptyAllocation()]);
    setRevisionReason('');
    onTaskSelected(response.taskId);
    await onRuntimeRefresh();
  });

  const openArtifact = async (kind: string, path: string): Promise<void> => {
    setOpening(kind);
    setError('');
    try {
      const response = await window.electron.openLocalFile({ path });
      if (!response.ok) throw new Error(response.error || '系统未能打开该文件');
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setOpening('');
    }
  };

  const summaryItems: Array<{ label: string; value: string; amount?: boolean }> = [
    { label: '发票', value: `${summary.invoiceCount} 张 / ${summary.invoiceTotal} CNY`, amount: true },
    { label: '银行流水', value: `${summary.bankTransactionCount} 笔 / ${summary.bankTransactionTotal} CNY`, amount: true },
    { label: '明细账', value: `${summary.ledgerEntryCount} 行` },
    { label: '匹配组', value: `${summary.matchGroupCount} 组 / 已匹配 ${summary.matchedAmount} CNY`, amount: true },
    { label: '未匹配发票', value: `${summary.unmatchedInvoiceAmount} CNY`, amount: true },
    { label: '未匹配银行流水', value: `${summary.unmatchedBankTransactionAmount} CNY`, amount: true },
    { label: '部分匹配发票', value: `${summary.partialInvoiceAmount} CNY`, amount: true },
    { label: '异常', value: `${summary.exceptionCount} 项` },
  ];

  return (
    <div className="space-y-4" data-testid="finance-result">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-stone-800 dark:text-slate-100">{task.title} · v{result.revision}</h4>
          <p className="mt-1 break-all font-mono text-[11px] text-stone-500 dark:text-slate-400">taskId：{task.id} · lineage：{result.lineageId}</p>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">完成版本更新于 {formatTime(task.updatedAt)} · 指纹 {result.fingerprint || '未提供'}</p>
        </div>
        <button type="button" className={primaryButtonClass} disabled={actionsDisabled} onClick={() => void deliver()}>
          {busy === 'delivery' ? '正在提交…' : '生成交付包'}
        </button>
      </div>
      {!active ? <p className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">当前仅可查看历史和打开已交付文件；交付、复核、修订均需启用 finance-cn。</p> : null}
      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p> : null}

      <section aria-labelledby={`summary-${task.id}`}>
        <h5 id={`summary-${task.id}`} className="mb-2 text-xs font-semibold">对账汇总</h5>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {summaryItems.map((item) => (
            <div className="rounded-lg bg-stone-50 p-2.5 dark:bg-slate-900/70" key={item.label}>
              <p className="text-[11px] text-stone-500 dark:text-slate-400">{item.label}</p>
              <p className={`mt-1 break-all text-xs font-medium ${item.amount ? 'font-mono' : ''}`}>{item.value}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-stone-500 dark:text-slate-400">金额保持十进制字符串；匹配与异常仅供人工判断，系统不会自动核销、过账或改写原文件。</p>
      </section>

      {result.warnings.length ? (
        <section className="rounded-lg bg-amber-50 p-2.5 dark:bg-amber-950/20">
          <h5 className="text-xs font-medium text-amber-800 dark:text-amber-300">运行警告</h5>
          <ul className="mt-1 list-inside list-disc text-[11px] text-amber-800 dark:text-amber-300">{result.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </section>
      ) : null}

      <section aria-labelledby={`sources-${task.id}`}>
        <h5 id={`sources-${task.id}`} className="mb-2 text-xs font-semibold">来源快照与列映射</h5>
        <div className="space-y-2">
          {result.sources.map((source) => (
            <article className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" key={source.id}>
              <div className="flex flex-wrap justify-between gap-2 text-xs">
                <strong>{SOURCE_LABELS[source.kind]} · {source.name}</strong>
                <span>{source.recordCount} 条有效记录</span>
              </div>
              <p className="mt-1 break-all text-[11px] text-stone-500 dark:text-slate-400">{source.originalPath}</p>
              <p className="mt-1 font-mono text-[11px] text-stone-500 dark:text-slate-400">{source.sheet}!{source.range} · {source.hasHeader ? '首行表头' : '无表头'} · SHA-256 {source.sha256}</p>
              <details className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
                <summary className="cursor-pointer">查看快照路径、映射和来源警告</summary>
                <p className="mt-1 break-all">快照：{source.snapshotPath}</p>
                <pre className="mt-1 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2 font-mono dark:bg-slate-900">{JSON.stringify(source.mapping, null, 2)}</pre>
                {source.warnings.map((warning) => <p className="mt-1 text-amber-700 dark:text-amber-300" key={warning}>{warning}</p>)}
              </details>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby={`exceptions-${task.id}`}>
        <h5 id={`exceptions-${task.id}`} className="mb-2 text-xs font-semibold">异常与人工复核（{reconciliation.exceptions.length}）</h5>
        {reconciliation.exceptions.length ? (
          <fieldset disabled={actionsDisabled} className="space-y-3 disabled:opacity-70">
            <div className="max-h-80 space-y-2 overflow-auto pr-1">
              {reconciliation.exceptions.map((exception, index) => {
                const id = financeExceptionId(exception);
                const existingDecision = decisions.get(id);
                return (
                  <article className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" key={`${id}-${index}`}>
                    <label className="flex cursor-pointer items-start gap-2 text-xs">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        aria-label={`选择复核异常 ${index + 1}`}
                        checked={reviewIds.includes(id)}
                        onChange={(event) => setReviewIds((current) => event.target.checked ? [...new Set([...current, id])] : current.filter((item) => item !== id))}
                      />
                      <span>
                        <span className={exception.severity === 'error' ? 'font-medium text-rose-700 dark:text-rose-300' : 'font-medium text-amber-700 dark:text-amber-300'}>{exception.code} · {exception.severity === 'error' ? '错误' : '警告'}</span>
                        <span className="mt-1 block">{exception.message}</span>
                      </span>
                    </label>
                    {exception.recordIds.length ? <p className="mt-1 break-all text-[11px] text-stone-500">记录：{exception.recordIds.join('、')}</p> : null}
                    {exception.candidateIds.length ? <p className="mt-1 break-all text-[11px] text-stone-500">候选组：{exception.candidateIds.join('、')}</p> : null}
                    {exception.sourceRefs.length ? <p className="mt-1 break-all font-mono text-[11px] text-stone-500">来源：{exception.sourceRefs.map((source) => `${source.address}${source.field ? ` (${source.field})` : ''}`).join('；')}</p> : null}
                    {existingDecision ? <p className="mt-2 rounded bg-stone-50 p-2 text-[11px] text-stone-600 dark:bg-slate-900 dark:text-slate-300">已复核：{existingDecision.decision === 'reviewed' ? '确认已审阅' : '驳回候选'} · {existingDecision.reason} · {formatTime(existingDecision.decidedAt)}</p> : null}
                  </article>
                );
              })}
            </div>
            <div className="grid gap-2 md:grid-cols-[180px_1fr_auto] md:items-end">
              <label className="text-[11px] text-stone-600 dark:text-slate-400">复核决定
                <select aria-label="复核决定" className={`${inputClass} mt-1`} value={decision} onChange={(event) => setDecision(event.target.value as 'reviewed' | 'rejected')}>
                  <option value="reviewed">确认已审阅</option>
                  <option value="rejected">驳回候选</option>
                </select>
              </label>
              <label className="text-[11px] text-stone-600 dark:text-slate-400">复核理由
                <input aria-label="复核理由" className={`${inputClass} mt-1`} value={reviewReason} maxLength={500} placeholder="记录人工判断依据（必填）" onChange={(event) => setReviewReason(event.target.value)} />
              </label>
              <button type="button" className={buttonClass} disabled={actionsDisabled} onClick={() => void review()}>{busy === 'review' ? '正在提交…' : '提交复核'}</button>
            </div>
          </fieldset>
        ) : <p className="rounded-lg bg-stone-50 p-3 text-xs text-stone-500 dark:bg-slate-900 dark:text-slate-400">本版本没有异常；仍需由经办人确认是否生成交付。</p>}
      </section>

      <section aria-labelledby={`revision-${task.id}`}>
        <div className="mb-2">
          <h5 id={`revision-${task.id}`} className="text-xs font-semibold">人工分摊修订</h5>
          <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">基于 taskId {task.id} 创建新版本。多行使用相同分摊组 ID 可组成 1:N 或 N:1；金额始终按字符串提交。</p>
        </div>
        <fieldset disabled={actionsDisabled} className="space-y-2 disabled:opacity-70">
          {allocations.map((item, index) => (
            <div className="rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" key={index}>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-medium">分摊行 {index + 1}</span>
                {allocations.length > 1 ? <button type="button" className="text-[11px] text-rose-600" onClick={() => setAllocations((current) => current.filter((_, itemIndex) => itemIndex !== index))}>删除本行</button> : null}
              </div>
              <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                <label className="text-[11px] text-stone-600 dark:text-slate-400">分摊组 ID
                  <input aria-label={`分摊组 ID ${index + 1}`} className={`${inputClass} mt-1`} value={item.groupId} onChange={(event) => setAllocations((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, groupId: event.target.value } : row))} />
                </label>
                <label className="text-[11px] text-stone-600 dark:text-slate-400">发票记录 ID
                  <input aria-label={`发票记录 ID ${index + 1}`} className={`${inputClass} mt-1`} value={item.invoiceId} onChange={(event) => setAllocations((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, invoiceId: event.target.value } : row))} />
                </label>
                <label className="text-[11px] text-stone-600 dark:text-slate-400">银行流水记录 ID
                  <input aria-label={`银行流水记录 ID ${index + 1}`} className={`${inputClass} mt-1`} value={item.bankTransactionId} onChange={(event) => setAllocations((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, bankTransactionId: event.target.value } : row))} />
                </label>
                <label className="text-[11px] text-stone-600 dark:text-slate-400">分摊金额（CNY）
                  <input type="text" inputMode="decimal" aria-label={`分摊金额 ${index + 1}`} className={`${inputClass} mt-1 font-mono`} value={item.amount} placeholder="例如 1000.00" onChange={(event) => setAllocations((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, amount: event.target.value } : row))} />
                </label>
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-end gap-2">
            <button type="button" className={buttonClass} onClick={() => setAllocations((current) => [...current, emptyAllocation()])}>添加分摊行</button>
            <label className="min-w-56 flex-1 text-[11px] text-stone-600 dark:text-slate-400">修订理由
              <input aria-label="修订理由" className={`${inputClass} mt-1`} value={revisionReason} placeholder="说明人工分摊依据（必填）" onChange={(event) => setRevisionReason(event.target.value)} />
            </label>
            <button type="button" className={buttonClass} disabled={actionsDisabled} onClick={() => void revise()}>{busy === 'revision' ? '正在提交…' : '创建人工分摊修订'}</button>
          </div>
        </fieldset>
      </section>

      <section aria-labelledby={`delivery-${task.id}`}>
        <h5 id={`delivery-${task.id}`} className="mb-2 text-xs font-semibold">已生成交付</h5>
        {deliveries.length ? deliveries.map((delivery) => {
          const artifacts = [
            { key: 'workbook', label: '打开工作簿', file: delivery.workbook },
            { key: 'explanation', label: '打开说明', file: delivery.explanation },
            { key: 'run', label: '打开运行记录', file: delivery.run },
            { key: 'archive', label: '打开归档包', file: delivery.archive },
          ];
          return (
            <article className="mb-2 rounded-lg border border-stone-200 p-2.5 dark:border-slate-700" key={delivery.generationId}>
              <p className="break-all text-[11px] text-stone-500 dark:text-slate-400">{delivery.generationId} · {formatTime(delivery.createdAt)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {artifacts.map((artifact) => <button type="button" className={buttonClass} key={artifact.key} disabled={opening === artifact.key} onClick={() => void openArtifact(artifact.key, artifact.file.path)}>{opening === artifact.key ? '正在打开…' : artifact.label}</button>)}
              </div>
              <p className="mt-2 break-all font-mono text-[11px] text-stone-500 dark:text-slate-400">归档 SHA-256：{delivery.archiveSha256}</p>
            </article>
          );
        }) : <p className="text-[11px] text-stone-500 dark:text-slate-400">尚无交付版本。启用 finance-cn 后可基于当前已完成结果生成；系统不会自动交付。</p>}
      </section>
    </div>
  );
}
