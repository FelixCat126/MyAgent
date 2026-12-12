import React, { useEffect, useMemo, useState } from 'react';
import { FiAward, FiCheck, FiDownload, FiGitBranch, FiPlay, FiRefreshCw, FiX } from 'react-icons/fi';
import type { Message, ModelConfig } from '../../types';
import { useChatStore } from '../../store/chatStore';
import { useModelStore } from '../../store/modelStore';
import { resolveModelConnection } from '../../store/connectionStore';
import { useI18n } from '../../hooks/useI18n';
import { showError } from '../../store/errorStore';
import MarkdownContent from '../../components/MarkdownContent';
import { newId } from '../../utils/newId';
import { runComparison } from './runComparison';
import { runComparisonJudge } from './judgeComparison';
import { prepareComparisonMessages, initialComparisonPrompt } from './prepareComparison';
import { comparisonToJson, comparisonToMarkdown } from './exportComparison';
import { getCompareCopy } from './i18n';
import type { ComparisonRun } from './types';

function usableChatModels(models: ModelConfig[]): ModelConfig[] {
  return models.filter((model) => model.isChatModel !== false);
}

function costText(candidate: ComparisonRun['candidates'][number], unavailable: string): string {
  return typeof candidate.estimatedCost === 'number' ? `${candidate.currency ?? ''} ${candidate.estimatedCost.toFixed(6)}` : unavailable;
}

export const ComparisonPanel: React.FC<{
  sessionId: string;
  originMessages: Message[];
  originDraft: string;
  activeModelId?: string;
  onClose: () => void;
}> = ({ sessionId, originMessages, originDraft, activeModelId, onClose }) => {
  const { locale } = useI18n();
  const copy = getCompareCopy(locale);
  const models = useModelStore((state) => state.models);
  const chatModels = useMemo(() => usableChatModels(models), [models]);
  const session = useChatStore((state) => state.sessions.find((item) => item.id === sessionId));
  const comparisons = session?.comparisons ?? [];
  const [prompt, setPrompt] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [judgeId, setJudgeId] = useState('');
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [taskKind, setTaskKind] = useState<'chat' | 'code' | 'summarize'>('chat');
  const [error, setError] = useState('');
  const activeRun = comparisons.find((run) => run.id === activeRunId) ?? null;

  useEffect(() => {
    setPrompt(initialComparisonPrompt(originDraft, originMessages));
    const preferred = activeModelId && chatModels.some((model) => model.id === activeModelId) ? activeModelId : chatModels[0]?.id;
    const second = chatModels.find((model) => model.id !== preferred)?.id;
    setSelectedIds([preferred, second].filter((id): id is string => Boolean(id)).slice(0, 2));
    setActiveRunId(comparisons[0]?.id ?? null);
    setJudgeId('');
    setError('');
  }, [sessionId]);

  const filteredModels = chatModels.filter((model) => `${model.name} ${model.modelName} ${model.provider}`.toLowerCase().includes(query.trim().toLowerCase()));
  const running = activeRun?.status === 'running';
  const judgeRunning = activeRun?.judge?.status === 'running';

  const execute = async () => {
    if (!prompt.trim()) { setError(copy.needPrompt); return; }
    if (selectedIds.length < 2 || selectedIds.length > 4) { setError(copy.needModels); return; }
    const selected = selectedIds.map((id) => chatModels.find((model) => model.id === id)).filter((model): model is ModelConfig => Boolean(model));
    if (selected.length !== selectedIds.length) { setError(copy.modelMissing); return; }
    setError('');
    const id = newId();
    const prepared = prepareComparisonMessages({ prompt: prompt.trim(), originDraft, originMessages, id: `comparison-user-${id}` });
    setActiveRunId(id);
    try {
      const result = await runComparison<Message[], { locale: 'zh' | 'en' }>({
        id,
        candidates: selected.map((model) => ({ id: model.id, name: model.name, pricing: model.pricing })),
        messages: prepared.messages,
        sourceUserMessageId: prepared.sourceUserMessageId,
        payload: { locale },
        onStart: (run) => useChatStore.getState().upsertComparison(sessionId, { ...run, taskKind }),
        executor: async ({ candidate, messages, payload }) => {
          const model = selected.find((item) => item.id === candidate.id);
          if (!model) throw new Error(copy.modelMissing);
          return window.electron.callModel(messages, resolveModelConnection(model), {
            locale: payload?.locale ?? locale,
            kind: 'compare',
            requestId: id,
          });
        },
      });
      useChatStore.getState().upsertComparison(sessionId, { ...result, taskKind });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const runJudge = async () => {
    if (!activeRun || !judgeId || judgeRunning) return;
    const judge = chatModels.find((model) => model.id === judgeId);
    if (!judge) { setError(copy.modelMissing); return; }
    try {
      const result = await runComparisonJudge({
        run: activeRun,
        judge: { id: judge.id, name: judge.name, pricing: judge.pricing },
        locale,
        onStart: (judgeResult) => useChatStore.getState().updateComparison(sessionId, activeRun.id, { judge: judgeResult }),
        executor: ({ messages, payload }) => window.electron.callModel(messages, resolveModelConnection(judge), {
          locale: payload.locale,
          kind: 'judge',
          requestId: activeRun.id,
        }),
      });
      useChatStore.getState().updateComparison(sessionId, activeRun.id, { judge: result });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const exportRun = async (format: 'md' | 'json') => {
    if (!activeRun) return;
    const result = await window.electron.saveTextFile({
      defaultName: `model-comparison-${new Date(activeRun.startedAt).toISOString().slice(0, 10)}.${format === 'md' ? 'md' : 'json'}`,
      content: format === 'md' ? comparisonToMarkdown(activeRun) : comparisonToJson(activeRun),
      filters: [{ name: format.toUpperCase(), extensions: [format === 'md' ? 'md' : 'json'] }],
    });
    if (!result.ok && result.error) showError('common.operationFailed', { detail: result.error });
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={copy.title}>
      <div className="flex h-[88vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-stone-200 bg-stone-50 shadow-2xl dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
        <header className="flex shrink-0 items-center gap-3 border-b border-stone-200 px-5 py-3 dark:border-slate-800">
          <div className="min-w-0 flex-1"><h2 className="font-semibold text-stone-800 dark:text-slate-100">{copy.title}</h2><p className="text-xs text-stone-500 dark:text-slate-400">{copy.subtitle}</p></div>
          <select aria-label={copy.history} className="max-w-64 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" value={activeRunId ?? ''} onChange={(event) => setActiveRunId(event.target.value || null)}>
            <option value="">{copy.newComparison}</option>
            {comparisons.map((run) => <option key={run.id} value={run.id}>{new Date(run.startedAt).toLocaleString()} · {run.candidates.length}</option>)}
          </select>
          <button type="button" className="rounded-lg p-2 text-stone-500 dark:text-slate-400 hover:bg-stone-200 dark:hover:bg-slate-800" onClick={() => { setActiveRunId(null); setPrompt(initialComparisonPrompt(originDraft, originMessages)); }}>{copy.newComparison}</button>
          <button type="button" aria-label={copy.close} className="rounded-lg p-2 text-stone-500 dark:text-slate-400 hover:bg-stone-200 dark:hover:bg-slate-800" onClick={onClose}><FiX /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <section className="rounded-xl border border-stone-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-100">
            <label className="text-xs font-medium text-stone-600 dark:text-slate-300">{copy.prompt}</label>
            <textarea className="mt-2 min-h-24 w-full resize-y rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder={copy.promptPlaceholder} disabled={running} />
            <div className="mt-2 flex items-center gap-2 text-xs text-stone-500 dark:text-slate-400"><span>{locale === 'en' ? 'Task type' : '任务类型'}</span><select aria-label={locale === 'en' ? 'Task type' : '任务类型'} className="rounded-lg border border-stone-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" value={taskKind} onChange={(event) => setTaskKind(event.target.value as typeof taskKind)}><option value="chat">{locale === 'en' ? 'General chat' : '普通对话'}</option><option value="code">{locale === 'en' ? 'Code' : '代码任务'}</option><option value="summarize">{locale === 'en' ? 'Summarization' : '摘要整理'}</option></select></div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <input className="min-w-48 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={copy.candidateModels} aria-label={copy.candidateModels} />
              <span className="text-xs text-stone-500 dark:text-slate-400">{selectedIds.length}/4</span>
              <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-45" disabled={running || selectedIds.length < 2} onClick={() => void execute()}><FiPlay />{running ? copy.running : copy.run}</button>
            </div>
            <div className="mt-2 grid max-h-40 gap-1 overflow-y-auto rounded-lg border border-stone-200 p-2 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800">
              {filteredModels.map((model) => {
                const checked = selectedIds.includes(model.id);
                return <label key={model.id} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${checked ? 'bg-primary-50 text-primary-800 dark:bg-primary-950/40 dark:text-primary-200' : 'dark:text-slate-200'}`}><input type="checkbox" checked={checked} disabled={running || (!checked && selectedIds.length >= 4)} onChange={() => setSelectedIds((ids) => checked ? ids.filter((id) => id !== model.id) : [...ids, model.id])} /><span className="truncate">{model.name}</span><span className="ml-auto shrink-0 text-[10px] text-stone-400 dark:text-slate-500">{model.provider}</span></label>;
              })}
            </div>
            {error ? <p role="alert" className="mt-2 text-xs text-rose-600">{error}</p> : null}
          </section>

          {activeRun ? <section className="mt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-stone-500 dark:text-slate-400">{copy.statusRunning === '运行中' ? (activeRun.status === 'running' ? copy.statusRunning : activeRun.status === 'completed' ? copy.statusCompleted : copy.statusInterrupted) : activeRun.status} · {(activeRun.elapsedMs / 1000).toFixed(2)}s</span>
              <button type="button" className="ml-auto inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs dark:border-slate-700" onClick={() => void exportRun('md')}><FiDownload />{copy.exportMarkdown}</button>
              <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs dark:border-slate-700" onClick={() => void exportRun('json')}><FiDownload />{copy.exportJson}</button>
              <button type="button" disabled={activeRun.status === 'running' || Boolean(activeRun.savedAt) || !activeRun.candidates.some((candidate) => candidate.status === 'success')} className="inline-flex items-center gap-1 rounded-lg border border-primary-400 px-2.5 py-1.5 text-xs text-primary-700 disabled:opacity-45 dark:text-primary-300" onClick={() => useChatStore.getState().saveComparisonBranches(sessionId, activeRun.id)}><FiGitBranch />{activeRun.savedAt ? copy.saved : copy.save}</button>
            </div>
            <p className="text-[11px] text-stone-500 dark:text-slate-400">{copy.saveHint}</p>
            <div className="grid gap-3 xl:grid-cols-2">
              {activeRun.candidates.map((candidate) => <article key={candidate.candidate.id} className={`rounded-xl border bg-white p-4 dark:bg-slate-900/50 dark:text-slate-100 ${activeRun.manualBestCandidateId === candidate.candidate.id ? 'border-amber-400 ring-1 ring-amber-300' : 'border-stone-200 dark:border-slate-800'}`}>
                <div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{candidate.candidate.name}</h3>{activeRun.manualBestCandidateId === candidate.candidate.id ? <span className="text-[10px] text-amber-600">{copy.manualBestBadge}</span> : null}{activeRun.judge?.bestCandidateId === candidate.candidate.id ? <span className="text-[10px] text-violet-600">{copy.judgeBestBadge}</span> : null}<span className="text-[10px] text-stone-400 dark:text-slate-500">{candidate.status}</span></div>
                <div className="mt-1 flex flex-wrap gap-x-3 text-[10px] text-stone-500 dark:text-slate-400"><span>{copy.elapsed} {(candidate.elapsedMs / 1000).toFixed(2)}s</span><span>{copy.tokens} {candidate.usage?.totalTokens ?? copy.unavailable}</span><span>{copy.estimatedCost} {costText(candidate, copy.unavailable)}</span></div>
                {candidate.error ? <p className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{candidate.error}</p> : <div className="mt-3 max-h-[36vh] overflow-y-auto text-sm"><MarkdownContent text={candidate.content || copy.noContent} copyCodeLabel="Copy" /></div>}
                {candidate.reasoning ? <details className="mt-2 text-xs text-stone-500 dark:text-slate-400"><summary>{copy.reasoning}</summary><pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap">{candidate.reasoning}</pre></details> : null}
                <div className="mt-3 flex items-center gap-2 border-t border-stone-100 pt-2 dark:border-slate-800">
                  <button type="button" className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/30" onClick={() => useChatStore.getState().updateComparison(sessionId, activeRun.id, { manualBestCandidateId: candidate.candidate.id })}>{activeRun.manualBestCandidateId === candidate.candidate.id ? <FiCheck /> : <FiAward />}{copy.manualBest}</button>
                  {activeRun.judge?.scores?.[candidate.candidate.id] !== undefined ? <span className="ml-auto text-xs text-violet-600">{activeRun.judge.scores[candidate.candidate.id]}/10</span> : null}
                </div>
              </article>)}
            </div>
            <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 dark:border-violet-900/50 dark:bg-violet-950/20 dark:text-slate-100">
              <div className="flex flex-wrap items-center gap-2"><select aria-label={copy.judgeModel} className="rounded-lg border border-violet-300 bg-white px-2.5 py-1.5 text-xs dark:border-violet-800 dark:bg-slate-900 dark:text-slate-100" value={judgeId} onChange={(event) => setJudgeId(event.target.value)}><option value="">{copy.selectJudge}</option>{chatModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select><button type="button" disabled={!judgeId || judgeRunning || running} className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs text-white disabled:opacity-45" onClick={() => void runJudge()}><FiRefreshCw />{judgeRunning ? copy.judging : copy.runJudge}</button></div>
              {activeRun.judge ? <div className="mt-3 text-xs"><p className="font-medium">{copy.judgeResult} · {activeRun.judge.modelName} · {activeRun.judge.status}</p>{activeRun.judge.error ? <p className="mt-1 text-rose-600">{activeRun.judge.error}</p> : <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap font-sans leading-relaxed">{activeRun.judge.content}</pre>}</div> : null}
            </div>
          </section> : null}
        </div>
      </div>
    </div>
  );
};
