import React, { useEffect, useMemo, useState } from 'react';
import { FiAlertTriangle, FiCheck, FiFileText, FiSearch } from 'react-icons/fi';
import type {
  ProfessionalPackSourceSelection,
  ProfessionalPackWorkbookCandidate,
  ProfessionalPackWorkbookRejectedSource,
  ProfessionalPackWorkbookDiscoveryResult,
} from '../packs/api';
import type { PackSourcePickerControl } from './types';

interface CandidateDraft extends ProfessionalPackWorkbookCandidate {
  selected: boolean;
}

interface WorkbookDiscoveryPanelProps {
  sourceControl: PackSourcePickerControl;
  files: ProfessionalPackSourceSelection['files'];
  kindOptions: Array<{ value: string; label: string }>;
  disabled: boolean;
  onDiscover: (
    control: PackSourcePickerControl,
    files: ProfessionalPackSourceSelection['files'],
  ) => Promise<ProfessionalPackWorkbookDiscoveryResult>;
  onConfirm: (records: Record<string, unknown>[]) => void;
}

const inputClass = 'mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs text-stone-800 outline-none focus:border-cyan-600 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100';
const buttonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-700 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-600 dark:bg-slate-800/60 dark:text-slate-300 dark:hover:bg-slate-700';
const primaryButtonClass = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-cyan-800 bg-cyan-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-cyan-700 dark:bg-cyan-800 dark:hover:bg-cyan-700';
const SOURCE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const REJECTION_LABELS: Record<ProfessionalPackWorkbookRejectedSource['code'], string> = {
  unrecognized: '未识别', ambiguous: '类型歧义', 'missing-fields': '缺少必需字段', 'duplicate-file': '重复文件',
};
const COLUMN = /^[A-Z]{1,3}$/i;

function errorText(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

function confirmedRecord(candidate: CandidateDraft): Record<string, unknown> {
  return {
    id: candidate.sourceId.trim(),
    kind: candidate.kind,
    path: candidate.path,
    name: candidate.fileName,
    sheet: candidate.sheet,
    range: candidate.range,
    hasHeader: candidate.hasHeader,
    mapping: { columns: Object.fromEntries(candidate.mapping.columns ? Object.entries(candidate.mapping.columns).map(([field, column]) => [field, column.trim().toUpperCase()]) : []) },
    discoverySha256: candidate.discoverySha256,
    discoverySize: candidate.discoverySize,
  };
}

export const WorkbookDiscoveryPanel: React.FC<WorkbookDiscoveryPanelProps> = ({
  sourceControl,
  files,
  kindOptions,
  disabled,
  onDiscover,
  onConfirm,
}) => {
  const [candidates, setCandidates] = useState<CandidateDraft[]>([]);
  const [rejections, setRejections] = useState<ProfessionalPackWorkbookRejectedSource[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [boundary, setBoundary] = useState('');
  const [confirmed, setConfirmed] = useState('');
  const fileKey = useMemo(() => files.map((file) => file.path).join('\n'), [files]);

  useEffect(() => {
    setCandidates([]);
    setRejections([]);
    setBoundary('');
    setConfirmed('');
    setError('');
  }, [fileKey]);

  const updateCandidate = (candidateId: string, update: (current: CandidateDraft) => CandidateDraft): void => {
    setCandidates((current) => current.map((item) => item.candidateId === candidateId ? update(item) : item));
    setConfirmed('');
  };

  const discover = async (): Promise<void> => {
    if (disabled || busy || !files.length) return;
    setBusy(true);
    setError('');
    setConfirmed('');
    setRejections([]);
    try {
      const result = await onDiscover(sourceControl, files);
      setBoundary(result.boundary);
      setRejections(result.rejectedSources ?? []);
      setCandidates(result.candidates.map((candidate) => ({
        ...candidate,
        selected: candidate.kind !== null && candidate.confidence >= 0.85,
      })));
    } catch (reason) {
      setCandidates([]);
      setRejections([]);
      setError(`工作簿发现失败：${errorText(reason)}`);
    } finally {
      setBusy(false);
    }
  };

  const confirm = (): void => {
    const selected = candidates.filter((candidate) => candidate.selected);
    if (!selected.length) { setError('请至少勾选一项识别建议；未识别项不会自动采用'); return; }
    if (selected.some((candidate) => !candidate.kind)) { setError('勾选的来源必须明确选择来源类型，不能按“未识别”回填'); return; }
    if (selected.some((candidate) => !SOURCE_ID.test(candidate.sourceId.trim()))) { setError('来源 ID 须为 1–80 位字母、数字、点、下划线或连字符'); return; }
    const ids = selected.map((candidate) => candidate.sourceId.trim());
    if (new Set(ids).size !== ids.length) { setError('勾选来源的 ID 不得重复'); return; }
    for (const candidate of selected) {
      const columns = Object.values(candidate.mapping.columns).map((column) => column.trim().toUpperCase());
      if (columns.some((column) => !COLUMN.test(column))) { setError(`${candidate.sourceId} 的列映射必须使用 Excel 列字母`); return; }
      if (new Set(columns).size !== columns.length) { setError(`${candidate.sourceId} 不得把多个字段映射到同一列`); return; }
    }
    onConfirm(selected.map(confirmedRecord));
    setConfirmed(`已把 ${selected.length} 条未验真建议回填为来源草稿；请继续核对映射、期间和结账口径。`);
    setError('');
  };

  const selectedCount = candidates.filter((candidate) => candidate.selected).length;
  return <section className="space-y-3 rounded-xl border border-cyan-200 bg-cyan-50/40 p-3 dark:border-cyan-900 dark:bg-cyan-950/10" aria-label="工作簿识别与确认">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h4 className="text-xs font-semibold text-stone-800 dark:text-slate-100">工作簿识别与确认</h4>
        <p className="mt-1 text-[11px] leading-5 text-stone-500 dark:text-slate-400">逐 Sheet 生成类型和列映射建议。未识别项默认不选；确认只回填草稿，不启动对账或结账。</p>
      </div>
      <button type="button" className={buttonClass} disabled={disabled || busy || !files.length} onClick={() => void discover()}>
        <FiSearch />{busy ? '正在识别…' : candidates.length ? '重新识别工作簿' : '识别已选工作簿'}
      </button>
    </div>
    <p className="text-[11px] text-stone-500 dark:text-slate-400">当前选择 {files.length} 份文件{candidates.length || rejections.length ? ` · ${candidates.length} 条可采用建议 · ${rejections.length} 项已排除 · 已勾选 ${selectedCount} 项` : ''}</p>
    {boundary ? <p role="note" className="rounded-lg bg-amber-50 p-2.5 text-[11px] leading-5 text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{boundary}</p> : null}
    {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
    {confirmed ? <p role="status" className="rounded-lg bg-emerald-50 p-2.5 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{confirmed}</p> : null}

    {candidates.length ? <div className="space-y-2">
      {candidates.map((candidate) => <article key={candidate.candidateId} className={`rounded-lg border p-3 ${candidate.selected ? 'border-cyan-300 bg-white dark:border-cyan-800 dark:bg-slate-900/50' : 'border-stone-200 bg-stone-50/70 dark:border-slate-700 dark:bg-slate-900/30'}`} data-candidate-id={candidate.candidateId}>
        <div className="flex flex-wrap items-start gap-3">
          <label className="mt-1 flex items-center gap-2 text-xs text-stone-700 dark:text-slate-300">
            <input
              type="checkbox"
              aria-label={`采用 ${candidate.fileName} / ${candidate.sheet}`}
              checked={candidate.selected}
              disabled={disabled}
              onChange={(event) => updateCandidate(candidate.candidateId, (current) => ({ ...current, selected: event.target.checked }))}
            />采用
          </label>
          <div className="min-w-0 flex-1">
            <p className="flex items-start gap-1.5 break-all text-xs font-medium text-stone-800 dark:text-slate-100"><FiFileText className="mt-0.5 shrink-0 text-cyan-700 dark:text-cyan-400" />{candidate.fileName} / {candidate.sheet}</p>
            <p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">{candidate.range} · 置信度 {Math.round(candidate.confidence * 100)}% · SHA-256 {candidate.discoverySha256.slice(0, 12)}…</p>
          </div>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">未验真建议</span>
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <label className="text-[11px] font-medium text-stone-600 dark:text-slate-400">来源 ID
            <input aria-label={`${candidate.candidateId} 来源 ID`} className={inputClass} value={candidate.sourceId} disabled={disabled || !candidate.selected} onChange={(event) => updateCandidate(candidate.candidateId, (current) => ({ ...current, sourceId: event.target.value }))} />
          </label>
          <label className="text-[11px] font-medium text-stone-600 dark:text-slate-400">来源类型
            <select aria-label={`${candidate.candidateId} 来源类型`} className={inputClass} value={candidate.kind ?? ''} disabled={disabled || !candidate.selected} onChange={(event) => updateCandidate(candidate.candidateId, (current) => ({ ...current, kind: event.target.value || null }))}>
              <option value="">未识别 / 不采用</option>
              {kindOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>
        <p className="mt-2 text-[11px] leading-5 text-stone-500 dark:text-slate-400">{candidate.reason}</p>
        {candidate.headers.length ? <p className="mt-1 break-words text-[10px] leading-4 text-stone-400 dark:text-slate-500">表头：{candidate.headers.filter(Boolean).join(' · ') || '—'}</p> : null}
        {candidate.missingFields.length ? <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-5 text-amber-700 dark:text-amber-300"><FiAlertTriangle className="mt-1 shrink-0" />运行前需补全或明确替代口径：{candidate.missingFields.join('、')}。允许先回填草稿，不会自动验真或强行计算。</p> : null}
        {Object.keys(candidate.mapping.columns).length ? <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(candidate.mapping.columns).map(([field, column]) => <label key={field} className="text-[10px] text-stone-500 dark:text-slate-400">{field}
            <input aria-label={`${candidate.candidateId} ${field} 列`} className={inputClass} value={column} disabled={disabled || !candidate.selected} onChange={(event) => updateCandidate(candidate.candidateId, (current) => ({
              ...current,
              mapping: { columns: { ...current.mapping.columns, [field]: event.target.value } },
            }))} />
          </label>)}
        </div> : null}
      </article>)}
    </div> : null}

    {rejections.length ? <section className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900 dark:bg-amber-950/10" aria-label="工作簿识别排除清单">
      <div>
        <h5 className="text-xs font-semibold text-amber-900 dark:text-amber-200">已排除，不会回填</h5>
        <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">这些文件或 Sheet 不进入来源确认、权威读取或后续计算；可在下方来源草稿中手工补全。</p>
      </div>
      {rejections.map((rejection) => <article key={rejection.rejectionId} className="rounded-lg border border-amber-200 bg-white p-3 dark:border-amber-900 dark:bg-slate-900/30" data-rejection-id={rejection.rejectionId}>
        <div className="flex flex-wrap items-start gap-2">
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{REJECTION_LABELS[rejection.code]}</span>
          <p className="min-w-0 flex-1 break-all text-xs font-medium text-stone-800 dark:text-slate-100">
            {rejection.fileName}{rejection.sheet ? ` / ${rejection.sheet}` : '（整份文件）'}
          </p>
          <span className="text-[10px] text-stone-400">SHA-256 {rejection.discoverySha256.slice(0, 12)}…</span>
        </div>
        <p className="mt-2 text-[11px] leading-5 text-stone-600 dark:text-slate-300">{rejection.reason}</p>
        {rejection.missingFields.length ? <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">需补全：{rejection.missingFields.join('、')}</p> : null}
        {rejection.duplicateOfFileId ? <p className="mt-1 text-[10px] text-stone-400">保留首份文件：{rejection.duplicateOfFileId}</p> : null}
      </article>)}
    </section> : null}

    {candidates.length ? <div className="flex justify-end border-t border-cyan-200 pt-3 dark:border-cyan-900">
      <button type="button" className={primaryButtonClass} disabled={disabled || busy || !selectedCount} onClick={confirm}><FiCheck />确认并回填 {selectedCount} 条来源草稿</button>
    </div> : null}
  </section>;
};

export default WorkbookDiscoveryPanel;
