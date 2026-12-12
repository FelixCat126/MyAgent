import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  buildFactTimeline,
  confirmCaseFact,
  createCaseFact,
  exactFactDate,
  FIRST_FACT_QUERY_LABELS,
  queryFirstFact,
  resolveFactDate,
  updateCaseFact,
} from './timeline';
import type {
  CaseFact,
  FactDate,
  FactDateField,
  FactEventType,
  FirstFactQuery,
} from './types';

const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';
const queries: FirstFactQuery[] = ['first-quality-objection', 'first-payment', 'first-delivery', 'first-demand'];
const eventLabels: Record<FactEventType, string> = {
  'quality-objection': '质量异议', payment: '付款', delivery: '交付', demand: '催告', other: '其他',
};
const fieldLabels: Record<FactDateField, string> = {
  occurredAt: '发生时间', sourceCreatedAt: '来源创建', capturedAt: '采集时间', recordedAt: '记录时间',
};

export interface FactTimelinePanelProps {
  workspaceId?: string;
  initialFacts?: CaseFact[];
  onChange?: (facts: CaseFact[]) => void;
}

function exactInputValue(date: FactDate): string {
  return date.kind === 'exact' ? date.value.slice(0, 10) : '';
}

export const FactTimelinePanel: React.FC<FactTimelinePanelProps> = ({ workspaceId = 'default', initialFacts = [], onChange }) => {
  const [facts, setFacts] = useState<CaseFact[]>(initialFacts);
  const initialSignature = useMemo(() => JSON.stringify(initialFacts), [initialFacts]);
  const previousInitialSignature = useRef(initialSignature);
  useEffect(() => {
    if (initialSignature === previousInitialSignature.current) return;
    previousInitialSignature.current = initialSignature;
    setFacts(initialFacts);
  }, [initialSignature, initialFacts]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [eventType, setEventType] = useState<FactEventType>('quality-objection');
  const [eventKey, setEventKey] = useState('');
  const [dateKind, setDateKind] = useState<FactDate['kind']>('exact');
  const [exactDate, setExactDate] = useState('');
  const [relativeAnchorFactId, setRelativeAnchorFactId] = useState('');
  const [relativeOffsetDays, setRelativeOffsetDays] = useState(0);
  const [inheritedFactId, setInheritedFactId] = useState('');
  const [sourceCreatedDate, setSourceCreatedDate] = useState('');
  const [capturedDate, setCapturedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [sourceRef, setSourceRef] = useState('');
  const [sourceExcerpt, setSourceExcerpt] = useState('');
  const [error, setError] = useState('');
  const editing = facts.find((fact) => fact.id === editingId);
  const timeline = useMemo(() => buildFactTimeline(facts, workspaceId), [facts, workspaceId]);

  useEffect(() => {
    onChange?.(facts);
  }, [facts]);

  const resetForm = () => {
    setEditingId(null);
    setText('');
    setEventType('quality-objection');
    setEventKey('');
    setDateKind('exact');
    setExactDate('');
    setRelativeAnchorFactId('');
    setRelativeOffsetDays(0);
    setInheritedFactId('');
    setSourceCreatedDate('');
    setCapturedDate(new Date().toISOString().slice(0, 10));
    setSourceRef('');
    setSourceExcerpt('');
    setError('');
  };

  const startEdit = (fact: CaseFact) => {
    setEditingId(fact.id);
    setText(fact.text);
    setEventType(fact.eventType);
    setEventKey(fact.eventKey ?? '');
    setDateKind(fact.occurredAt.kind);
    setExactDate(fact.occurredAt.kind === 'exact' ? fact.occurredAt.value : '');
    setRelativeAnchorFactId(fact.occurredAt.kind === 'relative' ? fact.occurredAt.anchorFactId ?? '' : '');
    setRelativeOffsetDays(fact.occurredAt.kind === 'relative' ? fact.occurredAt.offsetDays : 0);
    setInheritedFactId(fact.occurredAt.kind === 'inherited' ? fact.occurredAt.factId : '');
    setSourceCreatedDate(exactInputValue(fact.sourceCreatedAt));
    setCapturedDate(exactInputValue(fact.capturedAt));
    setSourceRef(fact.sources[0]?.ref ?? '');
    setSourceExcerpt(fact.sources[0]?.excerpt ?? '');
    setError('');
  };

  const occurredAt = (): FactDate => {
    if (dateKind === 'exact') return exactFactDate(exactDate.trim());
    if (dateKind === 'relative') return { kind: 'relative', anchorFactId: relativeAnchorFactId, offsetDays: relativeOffsetDays };
    if (dateKind === 'inherited') return { kind: 'inherited', factId: inheritedFactId };
    return { kind: 'unknown', reason: 'Not established by a source' };
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    setError('');
    if (!text.trim()) { setError('请输入事实内容'); return; }
    if (!sourceRef.trim()) { setError('必须填写真实来源编号；无来源事实不能用于首次查询'); return; }
    if (dateKind === 'exact' && !exactDate.trim()) { setError('请输入确定发生日期'); return; }
    if (dateKind === 'relative' && !relativeAnchorFactId) { setError('请选择相对日期的锚点事实'); return; }
    if (dateKind === 'inherited' && !inheritedFactId) { setError('请选择继承日期的来源事实'); return; }
    const sourceCreatedAt = sourceCreatedDate ? exactFactDate(sourceCreatedDate) : editing?.sourceCreatedAt ?? { kind: 'unknown' as const };
    const capturedAt = capturedDate ? exactFactDate(capturedDate) : editing?.capturedAt ?? { kind: 'unknown' as const };
    const sources = [{ ref: sourceRef.trim(), ...(sourceExcerpt.trim() ? { excerpt: sourceExcerpt.trim() } : {}) }, ...(editing?.sources.slice(1) ?? [])];
    let candidate: CaseFact;
    try {
      candidate = editing
        ? updateCaseFact(editing, { text, eventType, eventKey, occurredAt: occurredAt(), sourceCreatedAt, capturedAt, sources })
        : createCaseFact({ workspaceId, text, eventType, eventKey, occurredAt: occurredAt(), sourceCreatedAt, capturedAt, sources });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return;
    }
    const candidateTimeline = buildFactTimeline([...facts.filter((fact) => fact.id !== candidate.id), candidate], workspaceId);
    const dateIssue = candidateTimeline.issues.find((issue) => issue.factId === candidate.id && issue.field === 'occurredAt');
    if (dateIssue) { setError(`发生日期无法确定：${dateIssue.message}`); return; }
    setFacts((current) => editing ? current.map((fact) => fact.id === candidate.id ? candidate : fact) : [...current, candidate]);
    resetForm();
  };

  const confirm = (id: string) => {
    setFacts((current) => current.map((fact) => fact.id === id ? confirmCaseFact(fact) : fact));
  };

  const displayDate = (fact: CaseFact, field: FactDateField): string => {
    const date = fact[field];
    if (date.kind === 'unknown') return '未知';
    const resolved = resolveFactDate(date, facts, fact.id, field);
    if (!resolved) return '待核对';
    if (date.kind === 'relative') return `${resolved.value}（相对）`;
    if (date.kind === 'inherited') return `${resolved.value}（继承）`;
    return resolved.value;
  };

  return (
    <div className="space-y-4" data-testid="fact-timeline-panel">
      <div>
        <h3 className="text-sm font-medium">案件事实时间线</h3>
        <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">发生、来源创建、采集和记录时间分别保存；首次查询只使用带来源且日期可确定的事实。</p>
      </div>

      <form className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700" onSubmit={save} data-testid="fact-editor">
        <h4 className="text-xs font-semibold">{editing ? '编辑事实（保存后需重新确认）' : '构建事实'}</h4>
        <textarea aria-label="事实内容" className={`${inputClass} min-h-16`} value={text} onChange={(event) => setText(event.target.value)} placeholder="例如：买方通过微信提出设备质量异议" />
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs">事实类型<select aria-label="事实类型" className={`${inputClass} mt-1`} value={eventType} onChange={(event) => setEventType(event.target.value as FactEventType)}>{Object.entries(eventLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label className="text-xs">同一事件标识<input aria-label="同一事件标识" className={`${inputClass} mt-1`} value={eventKey} onChange={(event) => setEventKey(event.target.value)} placeholder="用于冲突检测，可选" /></label>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs">发生日期类型<select aria-label="发生日期类型" className={`${inputClass} mt-1`} value={dateKind} onChange={(event) => setDateKind(event.target.value as FactDate['kind'])}><option value="exact">确定日期</option><option value="relative">相对日期</option><option value="inherited">继承日期</option><option value="unknown">未知日期</option></select></label>
          {dateKind === 'exact' ? <label className="text-xs">确定发生日期<input aria-label="确定发生日期" className={`${inputClass} mt-1`} value={exactDate} onChange={(event) => setExactDate(event.target.value)} placeholder="YYYY-MM-DD 或 ISO 时间" /></label> : null}
          {dateKind === 'relative' ? <div className="grid grid-cols-[1fr_90px] gap-2"><label className="text-xs">锚点事实<select aria-label="相对日期锚点" className={`${inputClass} mt-1`} value={relativeAnchorFactId} onChange={(event) => setRelativeAnchorFactId(event.target.value)}><option value="">请选择</option>{facts.filter((fact) => fact.id !== editingId).map((fact) => <option key={fact.id} value={fact.id}>{fact.text}</option>)}</select></label><label className="text-xs">偏移天数<input aria-label="相对偏移天数" type="number" className={`${inputClass} mt-1`} value={relativeOffsetDays} onChange={(event) => setRelativeOffsetDays(Number(event.target.value))} /></label></div> : null}
          {dateKind === 'inherited' ? <label className="text-xs">继承自事实<select aria-label="继承日期锚点" className={`${inputClass} mt-1`} value={inheritedFactId} onChange={(event) => setInheritedFactId(event.target.value)}><option value="">请选择</option>{facts.filter((fact) => fact.id !== editingId).map((fact) => <option key={fact.id} value={fact.id}>{fact.text}</option>)}</select></label> : null}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs">来源创建日期<input aria-label="来源创建日期" type="date" className={`${inputClass} mt-1`} value={sourceCreatedDate} onChange={(event) => setSourceCreatedDate(event.target.value)} /></label>
          <label className="text-xs">采集日期<input aria-label="采集日期" type="date" className={`${inputClass} mt-1`} value={capturedDate} onChange={(event) => setCapturedDate(event.target.value)} /></label>
        </div>
        <div className="grid gap-2 sm:grid-cols-[140px_1fr]">
          <label className="text-xs">来源编号<input aria-label="来源编号" className={`${inputClass} mt-1`} value={sourceRef} onChange={(event) => setSourceRef(event.target.value)} placeholder="例如 E1 / W1" /></label>
          <label className="text-xs">来源摘录<input aria-label="来源摘录" className={`${inputClass} mt-1`} value={sourceExcerpt} onChange={(event) => setSourceExcerpt(event.target.value)} placeholder="支持该事实的原文" /></label>
        </div>
        {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
        <div className="flex gap-2"><button type="submit" className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-semibold text-white">{editing ? '保存事实' : '添加事实'}</button>{editing ? <button type="button" className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs dark:border-slate-600" onClick={resetForm}>取消编辑</button> : null}</div>
      </form>

      <section className="space-y-2" aria-label="首次事件查询" data-testid="first-query-results">
        <h4 className="text-xs font-semibold">确定性首次查询</h4>
        <div className="grid gap-2 sm:grid-cols-2">{queries.map((query) => {
          const result = queryFirstFact(facts, query, { workspaceId });
          return <article key={query} className="rounded-lg border border-stone-200 p-2.5 text-xs dark:border-slate-700" data-testid={`query-${query}`}><h5 className="font-medium">{FIRST_FACT_QUERY_LABELS[query]}</h5>{result.status === 'answered' ? <><p className="mt-1" data-testid={`${query}-date`}>{result.occurredAt?.value}</p><p className="mt-1 text-stone-500 dark:text-slate-400">{result.fact?.text}</p><p className="mt-1 text-primary-600 dark:text-primary-300">{result.stable ? '人工确认 · 稳定' : '待确认 · 暂定'} · 来源 {result.sources.map((source) => source.ref).join(', ')}</p></> : <p className="mt-1 text-stone-500">无可用来源事实</p>}</article>;
        })}</div>
      </section>

      <section className="space-y-2" data-testid="fact-conflicts">
        <h4 className="text-xs font-semibold">日期冲突</h4>
        {timeline.conflicts.length ? timeline.conflicts.map((conflict) => <article key={conflict.id} className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"><p className="font-medium">同一事件存在不同发生日期：{conflict.eventKey}</p><p className="mt-1">{conflict.dates.map((item) => `${item.factId}: ${item.value}`).join('；')}</p></article>) : <p className="text-xs text-stone-500">未发现日期冲突</p>}
        {timeline.issues.map((issue) => <p key={`${issue.factId}-${issue.field}-${issue.code}`} className="text-xs text-rose-600">{issue.factId} · {fieldLabels[issue.field]} · {issue.message}</p>)}
      </section>

      <section className="space-y-2" aria-label="事实列表">
        <h4 className="text-xs font-semibold">事实（{timeline.facts.length}）</h4>
        {timeline.facts.length ? timeline.facts.map((fact) => <article key={fact.id} className="space-y-2 rounded-xl border border-stone-200 p-3 text-xs dark:border-slate-700" data-testid={`fact-${fact.id}`}>
          <div className="flex flex-wrap items-start justify-between gap-2"><div><span className="mr-2 rounded bg-stone-100 px-1.5 py-0.5 dark:bg-slate-800">{eventLabels[fact.eventType]}</span><span className={fact.status === 'confirmed' ? 'text-emerald-600' : 'text-amber-600'}>{fact.status === 'confirmed' ? '已确认 · 稳定' : '待确认'}</span><p className="mt-2 text-sm">{fact.text}</p></div><div className="flex gap-1.5"><button type="button" aria-label={`编辑 ${fact.text}`} className="rounded border border-stone-300 px-2 py-1 dark:border-slate-600" onClick={() => startEdit(fact)}>编辑</button>{fact.status !== 'confirmed' ? <button type="button" aria-label={`确认 ${fact.text}`} className="rounded border border-emerald-300 px-2 py-1 text-emerald-700" onClick={() => confirm(fact.id)}>人工确认</button> : null}</div></div>
          <dl className="grid gap-1 text-stone-500 sm:grid-cols-2 dark:text-slate-400">{(Object.keys(fieldLabels) as FactDateField[]).map((field) => <div key={field}><dt className="inline">{fieldLabels[field]}：</dt><dd className="inline">{displayDate(fact, field)}</dd></div>)}</dl>
          <p className="text-stone-500 dark:text-slate-400">来源：{fact.sources.length ? fact.sources.map((source) => source.ref).join(', ') : '无（不参与查询）'}</p>
          {fact.sources[0]?.excerpt ? <blockquote className="border-l-2 border-stone-300 pl-2 text-stone-500 dark:text-slate-400">{fact.sources[0].excerpt}</blockquote> : null}
        </article>) : <p className="text-xs text-stone-500">尚未构建事实</p>}
      </section>
    </div>
  );
};
