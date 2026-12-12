import React, { useEffect, useMemo, useState } from 'react';
import { FiCheck, FiPlay, FiDownload } from 'react-icons/fi';
import { useModelStore } from '../../store/modelStore';
import { resolveModelConnection } from '../../store/connectionStore';
import { useSettingStore } from '../../store/settingStore';
import { useEvaluationDraftStore } from './draftStore';
import { clusterEvaluationFailures, type EvaluationCase, type EvaluationRunResult } from './types';
import { EVALUATION_SUITE_LABELS, FIXED_EVALUATION_SUITES, type EvaluationSuiteKind } from './suites';
import { privacyCandidates } from '../routing/privacyPolicy';

export const EvaluationLabPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const models = useModelStore((state) => state.models);
  const routingRules = useModelStore((state) => state.routingRules);
  const privacyMode = useModelStore((state) => state.routingPrivacyMode);
  const evaluationMinPassRate = useModelStore((state) => state.evaluationMinPassRate);
  const setRoutingRules = useModelStore((state) => state.setRoutingRules);
  const { cases, candidateIds, history, setCases, setCandidateIds, recordHistory } = useEvaluationDraftStore();
  const [jsonText, setJsonText] = useState(() => JSON.stringify(cases, null, 2));
  const [suiteKind, setSuiteKind] = useState<EvaluationSuiteKind>('chat');
  const [taskId, setTaskId] = useState('');
  const [result, setResult] = useState<EvaluationRunResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState('');
  const chatModels = privacyCandidates(models.filter((model) => model.isChatModel !== false), privacyMode);
  useEffect(() => { setJsonText(JSON.stringify(cases, null, 2)); }, [cases]);
  useEffect(() => {
    void window.electron.runtimeGetState().then((snapshot) => {
      for (const task of snapshot.tasks.filter((item) => item.kind === 'evaluation' && item.status === 'completed' && item.result).slice(-20)) {
        const completed = task.result as EvaluationRunResult;
        const firstKind = completed.cases[0]?.kind;
        const kind = completed.suiteKind ?? (firstKind && ['chat', 'code', 'summarize', 'legal', 'data'].includes(firstKind) ? firstKind as EvaluationSuiteKind : 'chat');
        recordHistory(kind, completed);
      }
    }).catch(() => undefined);
  }, [recordHistory]);
  useEffect(() => { if (result) recordHistory(result.suiteKind ?? suiteKind, result); }, [result, recordHistory]);

  useEffect(() => {
    if (!taskId || result) return;
    const timer = window.setInterval(() => {
      void window.electron.runtimeGetState().then((snapshot) => {
        const task = snapshot.tasks.find((item) => item.id === taskId);
        if (!task) return;
        if (task.status === 'completed') { setResult(task.result as EvaluationRunResult); setBusy(false); }
        else if (task.status === 'failed' || task.status === 'cancelled') { setError(task.error || 'Evaluation failed'); setBusy(false); }
      });
    }, 500);
    return () => window.clearInterval(timer);
  }, [taskId, result]);

  const run = async () => {
    setError(''); setResult(null); setBusy(true);
    try {
      const parsed = JSON.parse(jsonText) as EvaluationCase[];
      if (!Array.isArray(parsed) || !parsed.length) throw new Error(zh ? '请提供至少一个测试用例' : 'Add at least one case');
      setCases(parsed);
      if (!candidateIds.length) throw new Error(zh ? '请选择至少一个候选模型' : 'Select at least one model');
      const selected = candidateIds.map((id) => chatModels.find((model) => model.id === id)).filter((model): model is NonNullable<typeof model> => Boolean(model)).map(resolveModelConnection);
      const response = await window.electron.evaluationRun({ cases: parsed, models: selected, suiteKind });
      setTaskId(response.taskId);
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); setBusy(false); }
  };

  const best = useMemo(() => result?.candidates.slice().sort((a, b) => b.passRate - a.passRate || a.averageLatencyMs - b.averageLatencyMs || (a.totalCost ?? Infinity) - (b.totalCost ?? Infinity))[0], [result]);
  const clusters = useMemo(() => clusterEvaluationFailures(result?.candidates.flatMap((candidate) => candidate.cases) ?? []), [result]);
  const publish = () => {
    if (!best) return;
    if (best.passRate < evaluationMinPassRate) { setError(zh ? `最佳模型通过率 ${(best.passRate * 100).toFixed(1)}%，低于发布门禁 ${(evaluationMinPassRate * 100).toFixed(0)}%` : `Best pass rate is below the ${(evaluationMinPassRate * 100).toFixed(0)}% publication gate`); return; }
    setRoutingRules([{ id: `evaluation:${suiteKind}`, description: `评测集 ${result!.cases.length} 个用例，通过率 ${(best.passRate * 100).toFixed(1)}%`, enabled: true, match: { kind: suiteKind }, preferModelId: best.modelId }, ...routingRules.filter((rule) => rule.id !== `evaluation:${suiteKind}`)]);
    setPublished(best.modelId);
  };

  return (
    <div className="space-y-4" data-testid="evaluation-lab-panel">
      <div><h3 className="text-sm font-medium">{zh ? 'Agent 评估与优化实验室' : 'Agent evaluation & optimization lab'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '固定用例回归，比较正确率、引文、延迟和费用；发布路由前必须人工确认。' : 'Repeatable regression for accuracy, citations, latency and cost. Routing changes require your approval.'}</p></div>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]"><label className="text-xs">{zh ? '评测任务类型' : 'Evaluation kind'}<select aria-label={zh ? '评测任务类型' : 'Evaluation kind'} className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900" value={suiteKind} onChange={(event) => { const kind = event.target.value as EvaluationSuiteKind; setSuiteKind(kind); setCases(FIXED_EVALUATION_SUITES[kind].map((item) => ({ ...item, expected: { ...item.expected } }))); }}>{Object.entries(EVALUATION_SUITE_LABELS).map(([kind, labels]) => <option key={kind} value={kind}>{zh ? labels.zh : labels.en}</option>)}</select></label><button type="button" disabled={busy} className="self-end inline-flex items-center gap-1 rounded-lg bg-primary-600 px-4 py-2 text-xs text-white disabled:opacity-45" onClick={() => void run()}><FiPlay />{busy ? (zh ? '运行中…' : 'Running…') : (zh ? '运行评测' : 'Run evaluation')}</button></div>
      <div className="text-xs"><div className="flex items-center justify-between gap-2"><span>{zh ? '测试用例 JSON（可编辑）' : 'Evaluation cases JSON'}</span><button type="button" className="text-primary-600 dark:text-primary-300" onClick={() => setCases(FIXED_EVALUATION_SUITES[suiteKind].map((item) => ({ ...item, expected: { ...item.expected } })))}>{zh ? '恢复固定套件' : 'Restore fixed suite'}</button></div><textarea aria-label={zh ? '测试用例 JSON' : 'Evaluation cases JSON'} className="mt-1 min-h-36 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900" value={jsonText} onChange={(event) => setJsonText(event.target.value)} /></div>
      <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">{chatModels.map((model) => <label key={model.id} className="flex items-center gap-2 rounded-lg border border-stone-200 px-2 py-1.5 text-xs dark:border-slate-700"><input type="checkbox" checked={candidateIds.includes(model.id)} onChange={(event) => setCandidateIds(event.target.checked ? [...candidateIds, model.id] : candidateIds.filter((id) => id !== model.id))} /><span className="truncate">{model.name}</span></label>)}</div>
      {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}
      {result ? <section className="space-y-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-medium">{zh ? '评测结果' : 'Evaluation result'}</h4><div className="flex gap-2"><button type="button" className="rounded-lg border border-stone-300 px-2.5 py-1 text-xs dark:border-slate-600" onClick={() => void window.electron.saveTextFile({ defaultName: 'evaluation.json', content: JSON.stringify(result, null, 2), filters: [{ name: 'JSON', extensions: ['json'] }] })}><FiDownload className="mr-1 inline" />JSON</button><span className="self-center text-[11px] text-stone-500 dark:text-slate-400">{zh ? '发布门禁' : 'Gate'} ≥ {(evaluationMinPassRate * 100).toFixed(0)}%</span>{best ? <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-primary-300 px-2.5 py-1 text-xs text-primary-700 dark:border-primary-700 dark:text-primary-300" onClick={publish}><FiCheck />{published === best.modelId ? (zh ? '已应用' : 'Applied') : (zh ? '应用为路由建议' : 'Apply recommendation')}</button> : null}</div></div>
        <div className="overflow-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead><tr className="text-stone-500"><th className="p-1">{zh ? '模型' : 'Model'}</th><th className="p-1">{zh ? '通过率' : 'Pass rate'}</th><th className="p-1">{zh ? '平均延迟' : 'Avg latency'}</th><th className="p-1">{zh ? '估算费用' : 'Cost'}</th><th className="p-1">Token</th></tr></thead><tbody>{result.candidates.map((candidate) => <tr key={candidate.modelId} className="border-t border-stone-100 dark:border-slate-800"><td className="p-1">{candidate.modelName}</td><td className="p-1">{(candidate.passRate * 100).toFixed(1)}%</td><td className="p-1">{candidate.averageLatencyMs.toFixed(0)}ms</td><td className="p-1">{candidate.totalCost === undefined ? '—' : `${candidate.currency ?? ''} ${candidate.totalCost.toFixed(6)}`}</td><td className="p-1">{candidate.totalTokens ?? '—'}</td></tr>)}</tbody></table></div>
        {Object.keys(clusters).length ? <p className="text-xs text-amber-600">{zh ? '失败聚类' : 'Failure clusters'}: {Object.entries(clusters).map(([kind, count]) => `${kind}=${count}`).join(' · ')}</p> : <p className="text-xs text-emerald-600">{zh ? '全部通过' : 'All passed'}</p>}
      </section> : null}
      {history.length ? <section className="space-y-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><h4 className="text-sm font-medium">{zh ? '回归历史' : 'Regression history'}</h4>{history.slice(0, 8).map((entry, index) => {
        const previous = history.slice(index + 1).find((item) => item.suiteKind === entry.suiteKind);
        return <article key={entry.id} className="rounded-lg bg-stone-50 p-2 text-xs dark:bg-slate-900/60"><div className="flex justify-between gap-2"><span>{EVALUATION_SUITE_LABELS[entry.suiteKind]?.[zh ? 'zh' : 'en']} · {entry.caseCount} {zh ? '用例' : 'cases'}</span><time className="text-stone-500 dark:text-slate-400">{new Date(entry.createdAt).toLocaleString()}</time></div><div className="mt-1 space-y-1">{entry.candidates.map((candidate) => {
          const old = previous?.candidates.find((item) => item.modelId === candidate.modelId);
          const delta = old ? candidate.passRate - old.passRate : undefined;
          return <p key={candidate.modelId}>{candidate.modelName} · {(candidate.passRate * 100).toFixed(1)}% · {candidate.averageLatencyMs.toFixed(0)}ms{delta !== undefined ? <span className={delta < 0 ? 'text-rose-600' : delta > 0 ? 'text-emerald-600' : 'text-stone-500 dark:text-slate-400'}> · {delta > 0 ? '+' : ''}{(delta * 100).toFixed(1)}pp</span> : null}</p>;
        })}</div></article>;
      })}</section> : null}
    </div>
  );
};
