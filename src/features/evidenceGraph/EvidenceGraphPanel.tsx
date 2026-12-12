import React, { useEffect, useMemo, useState } from 'react';
import { FiAlertTriangle, FiDownload, FiExternalLink, FiFileText, FiImage, FiLink } from 'react-icons/fi';
import { useSettingStore } from '../../store/settingStore';
import type { RuntimeSnapshot } from '../runtime/api';
import { evidenceAuditToMarkdown } from './audit';
import { formatSourceAnchor } from './anchors';
import { buildEvidenceGraph, claimSources, sourceClaims } from './graph';
import { researchBundlesFromRuntime } from './runtime';
import { useEvidenceStore } from './store';
import type { EvidenceSource, SourceAnchor } from './types';
import { VirtualList } from '../../components/VirtualList';

export interface EvidenceGraphPanelProps {
  /** Controlled active matter. Omit to use the persisted active matter/all matters. */
  matterId?: string;
  /** Optional host-supplied snapshot; otherwise the panel subscribes to runtime changes. */
  runtimeSnapshot?: RuntimeSnapshot | null;
  /** Alias for runtimeSnapshot for host convenience. */
  runtime?: RuntimeSnapshot | null;
  /** Hosts can implement precise page/line/cell/media navigation. */
  onOpenSource?: (source: EvidenceSource, anchor: SourceAnchor) => void;
}

type View = 'graph' | 'coverage' | 'conflicts' | 'invalid';

const relationColors = { support: '#10b981', contradict: '#f43f5e', context: '#94a3b8' } as const;
const buttonClass = 'rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs hover:bg-stone-50 disabled:opacity-45 dark:border-slate-600 dark:hover:bg-slate-800';

function short(value: string, length: number): string {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

function keyboardActivate(callback: () => void): React.KeyboardEventHandler<SVGGElement> {
  return (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      callback();
    }
  };
}

export const EvidenceGraphPanel: React.FC<EvidenceGraphPanelProps> = ({ matterId, runtimeSnapshot, runtime, onOpenSource }) => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const bundles = useEvidenceStore((state) => state.bundles);
  const storedMatterId = useEvidenceStore((state) => state.activeMatterId);
  const setActiveMatter = useEvidenceStore((state) => state.setActiveMatter);
  const activeMatterId = matterId ?? storedMatterId;
  const suppliedRuntime = runtimeSnapshot !== undefined ? runtimeSnapshot : runtime;
  const [fetchedRuntime, setFetchedRuntime] = useState<RuntimeSnapshot | null>(null);
  const [view, setView] = useState<View>('graph');
  const [selectedClaimId, setSelectedClaimId] = useState('');
  const [selectedSourceId, setSelectedSourceId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (suppliedRuntime !== undefined) return;
    let mounted = true;
    void window.electron.runtimeGetState().then((snapshot) => { if (mounted) setFetchedRuntime(snapshot); }).catch((reason) => {
      if (mounted) setError(reason instanceof Error ? reason.message : String(reason));
    });
    const off = window.electron.onRuntimeChanged((snapshot) => { if (mounted) setFetchedRuntime(snapshot); });
    return () => { mounted = false; off(); };
  }, [suppliedRuntime]);

  const runtimeBundles = useMemo(() => researchBundlesFromRuntime(suppliedRuntime !== undefined ? suppliedRuntime : fetchedRuntime, matterId), [suppliedRuntime, fetchedRuntime, matterId]);
  const allBundles = useMemo(() => [...new Map([...bundles, ...runtimeBundles].map((bundle) => [bundle.id, bundle])).values()], [bundles, runtimeBundles]);
  const graph = useMemo(() => buildEvidenceGraph(allBundles, activeMatterId), [allBundles, activeMatterId]);
  const matters = useMemo(() => [...new Set(allBundles.flatMap((bundle) => bundle.matterId ? [bundle.matterId] : []))].sort(), [allBundles]);
  const selectedClaim = graph.claims.find((claim) => claim.id === selectedClaimId) ?? graph.claims[0];
  const selectedSource = graph.sources.find((source) => source.id === selectedSourceId);
  const selectedBacklinks = selectedClaim ? claimSources(graph, selectedClaim.id) : [];

  const openArtifact = async (path: string) => {
    setError(''); setNotice('');
    try {
      const result = await window.electron.openLocalFile({ path });
      if (!result.ok) setError(result.error || (zh ? '无法打开来源文件' : 'Unable to open source file'));
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  const openSource = async (source: EvidenceSource, anchor: SourceAnchor = source.anchor) => {
    setError(''); setNotice('');
    if (onOpenSource) { onOpenSource(source, anchor); return; }
    if (anchor.path) { await openArtifact(anchor.path); return; }
    if (anchor.url) {
      try {
        const opened = window.open(anchor.url, '_blank', 'noopener,noreferrer');
        if (!opened) setError(zh ? '浏览器阻止了来源页面，请允许打开新窗口' : 'The browser blocked the source page.');
      } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
      return;
    }
    const artifact = anchor.domPath || anchor.screenshotPath || anchor.textPath;
    if (artifact) await openArtifact(artifact);
    else setError(zh ? '该来源没有可打开的位置' : 'This source has no openable location.');
  };

  const exportAudit = async () => {
    setError(''); setNotice('');
    try {
      const result = await window.electron.saveTextFile({
        defaultName: 'evidence-audit.md',
        content: evidenceAuditToMarkdown(graph),
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (result.ok) setNotice(zh ? '证据审计已导出' : 'Evidence audit exported');
      else if (result.error) setError(result.error);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  const visibleClaims = selectedClaim ? [selectedClaim, ...graph.claims.filter((claim) => claim.id !== selectedClaim.id)].slice(0, 8) : graph.claims.slice(0, 8);
  const visibleClaimIds = new Set(visibleClaims.map((claim) => claim.id));
  const relatedSourceIds = new Set(graph.edges.filter((edge) => visibleClaimIds.has(edge.claimId)).map((edge) => edge.sourceId));
  if (selectedSourceId) relatedSourceIds.add(selectedSourceId);
  const visibleSources = graph.sources.filter((source) => relatedSourceIds.has(source.id)).slice(0, 8);
  const visibleSourceIds = new Set(visibleSources.map((source) => source.id));
  const visibleEdges = graph.edges.filter((edge) => visibleClaimIds.has(edge.claimId) && visibleSourceIds.has(edge.sourceId));
  const graphHeight = Math.max(150, Math.max(visibleClaims.length, visibleSources.length) * 54 + 24);
  const claimY = new Map(visibleClaims.map((claim, index) => [claim.id, 16 + index * 54]));
  const sourceY = new Map(visibleSources.map((source, index) => [source.id, 16 + index * 54]));

  const selectClaim = (claimId: string) => { setSelectedClaimId(claimId); setSelectedSourceId(''); setView('graph'); };
  const sourceButton = (source: EvidenceSource, anchor: SourceAnchor, label?: string) => (
    <button type="button" className="inline-flex max-w-full items-start gap-1 text-left text-[11px] text-sky-600 hover:underline dark:text-sky-300" title={formatSourceAnchor(anchor)} onClick={() => void openSource(source, anchor)}>
      <FiExternalLink className="mt-0.5 shrink-0" /><span className="break-all">{label || formatSourceAnchor(anchor)}</span>
    </button>
  );

  return (
    <div className="space-y-4" data-testid="evidence-graph-panel">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="flex items-center gap-2 text-sm font-medium"><FiLink />{zh ? '统一证据图谱与报告核验' : 'Unified evidence graph & report audit'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '只接受真实来源清单与可定位锚点；回链有效不代表事实为真。' : 'Only captured sources and usable anchors are accepted; a valid backlink is not proof of truth.'}</p></div>
        <button type="button" className={buttonClass} onClick={() => void exportAudit()}><FiDownload className="mr-1 inline" />{zh ? '导出审计 MD' : 'Export audit MD'}</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-stone-500 dark:text-slate-400">{zh ? '当前事项' : 'Active matter'}
          <select aria-label={zh ? '当前事项' : 'Active matter'} disabled={matterId !== undefined} className="ml-2 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs disabled:opacity-70 dark:border-slate-600 dark:bg-slate-900" value={activeMatterId ?? ''} onChange={(event) => setActiveMatter(event.target.value || undefined)}>
            <option value="">{zh ? '全部事项（含未分组）' : 'All matters (including unscoped)'}</option>
            {matters.map((matter) => <option key={matter} value={matter}>{matter}</option>)}
          </select>
        </label>
        <span className="text-[11px] text-stone-400">{graph.summary.bundles} {zh ? '份报告' : 'bundles'}</span>
      </div>
      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: zh ? '去重来源' : 'Sources', value: graph.summary.sources, target: 'graph' as View },
          { label: zh ? '已回链声明' : 'Linked claims', value: `${graph.summary.validClaims}/${graph.summary.claims}`, target: 'graph' as View },
          { label: zh ? '支持/反对/上下文' : 'Relations', value: graph.summary.edges, target: 'graph' as View },
          { label: zh ? '覆盖缺口' : 'Coverage gaps', value: graph.summary.coverageGaps, target: 'coverage' as View },
          { label: zh ? '冲突/版本变化' : 'Conflicts', value: graph.summary.conflicts, target: 'conflicts' as View },
          { label: zh ? '无效引用' : 'Invalid citations', value: graph.summary.invalidCitations, target: 'invalid' as View },
        ].map((item) => <button key={item.label} type="button" onClick={() => setView(item.target)} className="rounded-xl bg-stone-50 p-2.5 text-left hover:bg-stone-100 dark:bg-slate-900/60 dark:hover:bg-slate-800"><p className="text-lg font-semibold">{item.value}</p><p className="mt-1 text-[10px] text-stone-500 dark:text-slate-400">{item.label}</p></button>)}
      </div>

      <div role="tablist" aria-label={zh ? '证据核验视图' : 'Evidence audit views'} className="flex flex-wrap gap-1 border-b border-stone-200 dark:border-slate-700">
        {([
          ['graph', zh ? '声明-来源图' : 'Claim-source graph'],
          ['coverage', `${zh ? '覆盖' : 'Coverage'} (${graph.coverage.length})`],
          ['conflicts', `${zh ? '冲突' : 'Conflicts'} (${graph.conflicts.length})`],
          ['invalid', `${zh ? '无效引用' : 'Invalid citations'} (${graph.invalidCitations.length})`],
        ] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={view === key} className={`border-b-2 px-3 py-2 text-xs ${view === key ? 'border-primary-500 text-primary-600 dark:text-primary-300' : 'border-transparent text-stone-500'}`} onClick={() => setView(key)}>{label}</button>)}
      </div>

      {!graph.claims.length ? <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-xs text-stone-500 dark:border-slate-700 dark:text-slate-400">{zh ? '当前范围没有证据声明。主流程注册报告或完成 runtime 研究后将在此显示。' : 'No claims in this scope. Registered reports and completed runtime research will appear here.'}</div> : null}

      {view === 'graph' && graph.claims.length ? <div className="space-y-3">
        <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white dark:border-slate-700 dark:bg-slate-900/40">
          <svg className="min-w-[760px]" width="860" height={graphHeight} viewBox={`0 0 860 ${graphHeight}`} preserveAspectRatio="xMinYMin meet" style={{ height: graphHeight }} role="img" aria-label={zh ? '可交互声明来源图' : 'Interactive claim-source graph'} data-testid="claim-source-graph">
            {visibleEdges.map((edge) => <line key={edge.id} x1="286" x2="574" y1={(claimY.get(edge.claimId) ?? 0) + 18} y2={(sourceY.get(edge.sourceId) ?? 0) + 18} stroke={relationColors[edge.relation]} strokeWidth={edge.relation === 'contradict' ? 2.5 : 1.5} strokeDasharray={edge.relation === 'context' ? '4 3' : undefined} opacity="0.75"><title>{edge.relation}</title></line>)}
            {visibleClaims.map((claim) => {
              const y = claimY.get(claim.id) ?? 0;
              const selected = selectedClaim?.id === claim.id;
              return <g key={claim.id} role="button" tabIndex={0} aria-label={`${zh ? '声明' : 'Claim'}: ${claim.text}`} onClick={() => selectClaim(claim.id)} onKeyDown={keyboardActivate(() => selectClaim(claim.id))} className="cursor-pointer outline-none"><rect x="16" y={y} width="270" height="38" rx="8" fill={selected ? '#eff6ff' : '#fafaf9'} stroke={claim.citationStatus === 'valid' ? '#60a5fa' : '#f59e0b'} /><text x="28" y={y + 23} fontSize="11" fill="currentColor">{short(claim.text, 31)}</text><title>{claim.text}</title></g>;
            })}
            {visibleSources.map((source) => {
              const y = sourceY.get(source.id) ?? 0;
              const selected = selectedSource?.id === source.id;
              return <g key={source.id} role="button" tabIndex={0} aria-label={`${zh ? '来源' : 'Source'}: ${source.title}`} onClick={() => setSelectedSourceId(source.id)} onKeyDown={keyboardActivate(() => setSelectedSourceId(source.id))} className="cursor-pointer outline-none"><rect x="574" y={y} width="270" height="38" rx="8" fill={selected ? '#ecfdf5' : '#fafaf9'} stroke="#34d399" /><text x="586" y={y + 23} fontSize="11" fill="currentColor">{short(`[${source.ref}] ${source.title}`, 31)}</text><title>{source.title}</title></g>;
            })}
          </svg>
        </div>
        <div className="flex flex-wrap gap-3 text-[10px] text-stone-500 dark:text-slate-400"><span className="text-emerald-600">— {zh ? '支持' : 'support'}</span><span className="text-rose-600">— {zh ? '反对' : 'contradict'}</span><span className="text-slate-400">- - {zh ? '上下文' : 'context'}</span><span>{zh ? '点击节点筛选声明或查看来源。' : 'Select nodes to inspect claims or sources.'}</span></div>

        <div className="grid gap-3 lg:grid-cols-2">
          <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><h4 className="text-xs font-semibold">{zh ? '声明列表' : 'Claims'}</h4><VirtualList items={graph.claims} getKey={(claim) => claim.id} estimateHeight={54} maxHeight={320} renderItem={(claim) => <button type="button" className={`w-full rounded-lg border p-2 text-left text-xs ${selectedClaim?.id === claim.id ? 'border-primary-300 bg-primary-50/60 dark:border-primary-800 dark:bg-primary-950/20' : 'border-stone-100 dark:border-slate-800'}`} onClick={() => selectClaim(claim.id)}><span className={`mr-2 text-[10px] ${claim.citationStatus === 'valid' ? 'text-emerald-600' : 'text-amber-600'}`}>{claim.citationStatus === 'valid' ? (zh ? '已回链' : 'linked') : (zh ? '未核验' : 'unverified')}</span>{claim.text}</button>} /></section>
          <section className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><h4 className="text-xs font-semibold">{zh ? '选中声明的真实回链' : 'Backlinks for selected claim'}</h4>{selectedClaim ? <><p className="mt-2 text-xs">{selectedClaim.text}</p><div className="mt-3 space-y-2">{selectedBacklinks.map(({ edge, source }) => <div key={edge.id} className="rounded-lg bg-stone-50 p-2 dark:bg-slate-900/60"><p className={`text-[10px] ${edge.relation === 'contradict' ? 'text-rose-600' : edge.relation === 'support' ? 'text-emerald-600' : 'text-stone-500'}`}>{edge.relation} · [{source.ref}]</p>{sourceButton(source, edge.anchor)}<div className="mt-1 flex flex-wrap gap-1">{edge.anchor.domPath ? <button type="button" className="text-[10px] text-sky-600" onClick={() => void openArtifact(edge.anchor.domPath!)}><FiFileText className="mr-0.5 inline" />DOM</button> : null}{edge.anchor.screenshotPath ? <button type="button" className="text-[10px] text-sky-600" onClick={() => void openArtifact(edge.anchor.screenshotPath!)}><FiImage className="mr-0.5 inline" />{zh ? '截图' : 'Screenshot'}</button> : null}{edge.anchor.textPath ? <button type="button" className="text-[10px] text-sky-600" onClick={() => void openArtifact(edge.anchor.textPath!)}>{zh ? '正文快照' : 'Text snapshot'}</button> : null}</div></div>)}{!selectedBacklinks.length ? <p className="mt-2 flex items-center gap-1 text-xs text-amber-600"><FiAlertTriangle />{zh ? '没有有效来源，不能作为已核验结论。' : 'No valid source; this is not a verified conclusion.'}</p> : null}</div></> : null}</section>
        </div>
        {selectedSource ? <section className="rounded-xl border border-emerald-200 p-3 dark:border-emerald-900/60"><h4 className="text-xs font-semibold">[{selectedSource.refs.join(', ')}] {selectedSource.title}</h4><div className="mt-2">{sourceButton(selectedSource, selectedSource.anchor)}</div><p className="mt-2 text-[11px] text-stone-500">{selectedSource.capturedAt !== undefined ? `${zh ? '抓取' : 'Captured'}: ${new Date(selectedSource.capturedAt).toLocaleString()} · ` : ''}{selectedSource.contentHash ? `SHA-256: ${selectedSource.contentHash} · ` : ''}{selectedSource.version ? `${zh ? '版本' : 'Version'}: ${selectedSource.version}` : ''}</p><p className="mt-2 text-[11px] text-stone-500">{zh ? '关联声明' : 'Linked claims'}: {sourceClaims(graph, selectedSource.id).length}</p></section> : null}
        <details className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><summary className="cursor-pointer text-xs font-semibold">{zh ? '全部来源清单' : 'All sources'} ({graph.sources.length})</summary><VirtualList items={graph.sources} getKey={(source) => source.id} estimateHeight={82} maxHeight={480} renderItem={(source) => <div className="rounded-lg bg-stone-50 p-2 dark:bg-slate-900/60"><p className="text-[11px] font-medium">[{source.refs.join(', ')}] {source.title}</p><div className="mt-1">{sourceButton(source, source.anchor)}</div></div>} /></details>
      </div> : null}

      {view === 'coverage' ? <section className="space-y-2" data-testid="coverage-view">{graph.coverage.map((gap) => <article key={gap.id} className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs dark:border-amber-900/60 dark:bg-amber-950/20"><p><span className="mr-2 font-semibold text-amber-700 dark:text-amber-300">{gap.status}</span>{gap.subject}</p><p className="mt-1 text-stone-500 dark:text-slate-400">{gap.reason}</p>{gap.claimIds.map((id) => { const claim = graph.claims.find((item) => item.id === id); return claim ? <button key={id} type="button" className="mt-2 text-[11px] text-primary-600 hover:underline" onClick={() => selectClaim(id)}>{short(claim.text, 180)}</button> : null; })}</article>)}{!graph.coverage.length ? <p className="text-xs text-stone-500">{zh ? '当前范围没有记录的覆盖缺口。未记录不等于完整覆盖。' : 'No recorded gaps; absence of a record does not prove complete coverage.'}</p> : null}</section> : null}

      {view === 'conflicts' ? <section className="space-y-2" data-testid="conflicts-view">{graph.conflicts.map((conflict) => <article key={conflict.id} className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 text-xs dark:border-rose-900/60 dark:bg-rose-950/20"><p><span className="mr-2 font-semibold text-rose-600">{conflict.kind}</span>{conflict.description}</p><div className="mt-2 space-y-1">{conflict.claimIds.map((id) => { const claim = graph.claims.find((item) => item.id === id); return claim ? <button key={id} type="button" className="block text-left text-[11px] text-primary-600 hover:underline" onClick={() => selectClaim(id)}>{claim.text}</button> : null; })}</div></article>)}{!graph.conflicts.length ? <p className="text-xs text-stone-500">{zh ? '当前范围没有记录的冲突或版本变化。' : 'No recorded conflicts or version changes.'}</p> : null}</section> : null}

      {view === 'invalid' ? <section className="space-y-2" data-testid="invalid-citations-view">{graph.invalidCitations.map((citation) => <article key={citation.id} className="rounded-xl border border-amber-200 p-3 text-xs dark:border-amber-900/60"><p><span className="mr-2 font-semibold text-amber-700 dark:text-amber-300">{citation.reason}</span><code>{citation.reference || '(missing ref)'}</code></p><p className="mt-1">{citation.claimText}</p><p className="mt-1 text-stone-500 dark:text-slate-400">{citation.detail}</p>{citation.claimId && graph.claims.some((claim) => claim.id === citation.claimId) ? <button type="button" className="mt-2 text-[11px] text-primary-600 hover:underline" onClick={() => selectClaim(citation.claimId!)}>{zh ? '查看声明' : 'Inspect claim'}</button> : null}</article>)}{!graph.invalidCitations.length ? <p className="text-xs text-emerald-600">{zh ? '未发现无效或悬空引用。' : 'No invalid or dangling citations found.'}</p> : null}</section> : null}
    </div>
  );
};

export default EvidenceGraphPanel;
