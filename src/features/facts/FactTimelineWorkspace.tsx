import React, { useEffect, useMemo, useState } from 'react';
import { FiDownload } from 'react-icons/fi';
import { buildEvidenceGraph } from '../evidenceGraph/graph';
import { researchBundlesFromRuntime } from '../evidenceGraph/runtime';
import { useEvidenceStore } from '../evidenceGraph/store';
import type { RuntimeSnapshot } from '../runtime/api';
import { useMatterStore } from '../matters/store';
import { FactTimelinePanel } from './FactTimelinePanel';
import { importEvidenceFacts } from './import';
import { useFactTimelineStore } from './store';

export const FactTimelineWorkspace: React.FC<{ workspaceId?: string }> = ({ workspaceId: controlledWorkspace }) => {
  const activeMatterId = useMatterStore((state) => state.activeMatterId);
  const workspaceId = controlledWorkspace ?? activeMatterId ?? 'default';
  const facts = useFactTimelineStore((state) => state.factsByWorkspace[workspaceId] ?? []);
  const setFacts = useFactTimelineStore((state) => state.setFacts);
  const bundles = useEvidenceStore((state) => state.bundles);
  const storedMatterId = useEvidenceStore((state) => state.activeMatterId);
  const [runtime, setRuntime] = useState<RuntimeSnapshot | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let mounted = true;
    void window.electron.runtimeGetState().then((snapshot) => { if (mounted) setRuntime(snapshot); }).catch(() => undefined);
    return window.electron.onRuntimeChanged((snapshot) => { if (mounted) setRuntime(snapshot); });
  }, []);
  const runtimeBundles = useMemo(() => researchBundlesFromRuntime(runtime, workspaceId), [runtime, workspaceId]);
  const allBundles = useMemo(() => [...new Map([...bundles, ...runtimeBundles].map((bundle) => [bundle.id, bundle])).values()], [bundles, runtimeBundles]);
  const graph = useMemo(() => buildEvidenceGraph(allBundles, workspaceId === 'default' ? storedMatterId : workspaceId), [allBundles, workspaceId, storedMatterId]);
  return (
    <div className="space-y-3" data-testid="fact-timeline-workspace">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs dark:border-slate-600" onClick={() => { const next = importEvidenceFacts(graph, workspaceId, facts); setFacts(workspaceId, next); setNotice(`已保留 ${next.length} 条来源事实；明确日期与未知日期分别保存。`); }}><FiDownload />从当前证据导入</button><span className="text-xs text-stone-500 dark:text-slate-400">{facts.length} 条事实 · 人工确认后形成稳定查询集合</span></div>
      {notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
      <FactTimelinePanel key={workspaceId} workspaceId={workspaceId} initialFacts={facts} onChange={(next) => setFacts(workspaceId, next)} />
    </div>
  );
};
