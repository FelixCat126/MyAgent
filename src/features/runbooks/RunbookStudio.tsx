import React, { useEffect, useMemo, useState } from 'react';
import { FiDownload, FiGitBranch, FiPlay, FiPlus, FiRefreshCw, FiSquare, FiTrash2 } from 'react-icons/fi';
import { useModelStore } from '../../store/modelStore';
import { resolveModelConnection } from '../../store/connectionStore';
import { useSettingStore } from '../../store/settingStore';
import type { RuntimeAPI, RuntimeSnapshot, RuntimeTask } from '../runtime/api';
import { RUNBOOK_TEMPLATES, runbookTemplateById } from './templates';
import {
  extractRunbookVariableNames,
  validateRunbookSteps,
  type RunbookAPI,
  type RunbookStep,
  type RunbookTaskResult,
} from './types';
import { RunbookTaskDetails } from './RunbookTaskDetails';
import { useMatterStore } from '../matters/store';
import { registerEvidenceBundle } from '../evidenceGraph/store';
import type { SemanticDiffResult } from '../semanticDiff/types';
import type { MeetingActionItem, MeetingTurn } from '../meeting/transcript';
import { privacyCandidates } from '../routing/privacyPolicy';

export type RunbookStudioAPI = RunbookAPI
  & Pick<RuntimeAPI, 'runtimeGetState' | 'onRuntimeChanged' | 'runtimeCancelTask' | 'runtimeRetryTask'>
  & { openLocalFile(arg: { path: string }): Promise<{ ok: boolean; error?: string }> };

const inputClass = 'w-full min-w-0 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-cyan-500 focus:outline-none dark:border-slate-600 dark:bg-slate-900/50 dark:text-slate-100';
const buttonClass = 'inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-2 text-xs hover:bg-stone-100 disabled:opacity-40 dark:border-slate-600 dark:hover:bg-slate-700';
const modelStepKinds = new Set<RunbookStep['kind']>(['model', 'research', 'meeting', 'team']);

function defaultVariables(templateId: string): Record<string, string> {
  return Object.fromEntries(runbookTemplateById(templateId).variables.map((variable) => [variable.name, variable.defaultValue ?? '']));
}

function parseSteps(text: string): { steps: RunbookStep[]; error: '' } | { steps: null; error: string } {
  try {
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) return { steps: null, error: '步骤 JSON 必须是数组' };
    return { steps: value as RunbookStep[], error: '' };
  } catch (error) {
    return { steps: null, error: error instanceof Error ? error.message : String(error) };
  }
}

export const RunbookStudio: React.FC<{
  api?: RunbookStudioAPI;
  onStarted?: (taskId: string) => void;
}> = ({ api: providedApi, onStarted }) => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const models = useModelStore((state) => state.models);
  const privacyMode = useModelStore((state) => state.routingPrivacyMode);
  const chatModels = useMemo(() => privacyCandidates(models.filter((model) => model.isChatModel !== false), privacyMode), [models, privacyMode]);
  const workspaceId = useMatterStore((state) => state.activeMatterId) ?? undefined;
  const api = providedApi ?? window.electron as unknown as RunbookStudioAPI;
  const initialTemplate = RUNBOOK_TEMPLATES[0];
  const [templateId, setTemplateId] = useState(initialTemplate.id);
  const [title, setTitle] = useState(initialTemplate.name);
  const [stepsText, setStepsText] = useState(JSON.stringify(initialTemplate.steps, null, 2));
  const [variables, setVariables] = useState<Record<string, string>>(() => defaultVariables(initialTemplate.id));
  const [newVariableName, setNewVariableName] = useState('');
  const [defaultModelId, setDefaultModelId] = useState('');
  const [maxParallel, setMaxParallel] = useState(2);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>({ tasks: [], schedules: [], connections: [] });
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!chatModels.some((model) => model.id === defaultModelId)) setDefaultModelId(chatModels[0]?.id ?? '');
  }, [chatModels, defaultModelId]);
  useEffect(() => {
    let active = true;
    void api.runtimeGetState().then((value) => { if (active) setSnapshot(value); }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    const unsubscribe = api.onRuntimeChanged((value) => { if (active) setSnapshot(value); });
    return () => { active = false; unsubscribe(); };
  }, [api]);

  const template = runbookTemplateById(templateId);
  const parsed = useMemo(() => parseSteps(stepsText), [stepsText]);
  const referencedVariables = useMemo(() => parsed.steps ? extractRunbookVariableNames(parsed.steps) : [], [parsed.steps]);
  const variableNames = useMemo(() => [...new Set([...Object.keys(variables), ...referencedVariables])], [variables, referencedVariables]);
  const runs = useMemo(() => snapshot.tasks.filter((task) => (task.kind as string) === 'runbook' && (!workspaceId || task.workspaceId === workspaceId)).sort((a, b) => b.updatedAt - a.updatedAt), [snapshot.tasks, workspaceId]);
  const selectedTask = runs.find((task) => task.id === selectedTaskId) ?? runs[0];
  useEffect(() => {
    if (selectedTask?.status !== 'completed') return;
    const result = selectedTask.result as RunbookTaskResult | undefined;
    for (const output of Object.values(result?.outputs ?? {})) {
      const bundleId = `runbook:${selectedTask.id}:${output.stepId}`;
      if (output.kind === 'semantic-diff') registerEvidenceBundle(output.data as SemanticDiffResult, { matterId: selectedTask.workspaceId, bundleId });
      if (output.kind === 'meeting') {
        const data = output.data as { path: string; turns: MeetingTurn[]; actions: MeetingActionItem[] };
        if (data.path && Array.isArray(data.turns)) registerEvidenceBundle({ audioPath: data.path, turns: data.turns, actions: data.actions, createdAt: output.completedAt }, { matterId: selectedTask.workspaceId, bundleId });
      }
    }
  }, [selectedTask]);

  const loadTemplate = (id: string) => {
    const next = runbookTemplateById(id);
    setTemplateId(next.id);
    setTitle(next.name);
    setStepsText(JSON.stringify(next.steps, null, 2));
    setVariables(defaultVariables(next.id));
    setError('');
    setNotice('');
  };

  const updateSteps = (update: (steps: RunbookStep[]) => RunbookStep[]) => {
    if (!parsed.steps) return;
    setStepsText(JSON.stringify(update(parsed.steps), null, 2));
  };

  useEffect(() => {
    const listener = (event: Event) => {
      const templateId = (event as CustomEvent<{ templateId?: string }>).detail?.templateId;
      if (templateId && RUNBOOK_TEMPLATES.some((item) => item.id === templateId)) loadTemplate(templateId);
    };
    window.addEventListener('myagent-open-runbook-template', listener);
    return () => window.removeEventListener('myagent-open-runbook-template', listener);
  }, [templateId]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };

  const start = () => run(async () => {
    if (!parsed.steps) throw new Error(`步骤 JSON 无效：${parsed.error}`);
    const steps = parsed.steps.map((step) => modelStepKinds.has(step.kind) && !step.modelId && defaultModelId ? { ...step, modelId: defaultModelId } : step);
    const modelIds = new Set(steps.flatMap((step) => [step.modelId, ...Object.values(step.team?.roleModelIds ?? {})].filter((id): id is string => Boolean(id))));
    const requiredModels = chatModels.filter((model) => modelIds.has(model.id)).map(resolveModelConnection);
    const validation = validateRunbookSteps(steps, requiredModels);
    if (validation) throw new Error(validation);
    const missing = referencedVariables.filter((name) => !Object.prototype.hasOwnProperty.call(variables, name));
    if (missing.length) throw new Error(`缺少变量：${missing.join('、')}`);
    const missingRequired = template.variables.filter((variable) => variable.required && !(variables[variable.name] ?? '').trim());
    if (missingRequired.length) throw new Error(`请填写变量：${missingRequired.map((variable) => variable.label).join('、')}`);
    const result = await api.runbookRun({ templateId, title, steps, variables, models: requiredModels, maxParallel, workspaceId });
    setSelectedTaskId(result.taskId);
    setNotice(`${zh ? 'Runbook 已启动' : 'Runbook started'}：${result.taskId}`);
    onStarted?.(result.taskId);
  });

  const cancel = (task: RuntimeTask) => run(async () => {
    await api.runtimeCancelTask(task.id);
    setNotice(zh ? '已请求取消；已完成节点保留在检查点中。' : 'Cancellation requested; completed nodes remain checkpointed.');
  });
  const resume = (task: RuntimeTask) => run(async () => {
    await api.runtimeRetryTask(task.id);
    setNotice(task.status === 'awaiting_action' ? (zh ? '人工审核已确认，继续执行。' : 'Review approved; execution resumed.') : (zh ? '已从检查点恢复。' : 'Resumed from checkpoint.'));
  });

  return (
    <section className="min-w-0 space-y-5 [container-type:inline-size]" data-testid="runbook-studio">
      <div>
        <h3 className="flex items-center gap-2 text-base font-semibold"><FiGitBranch />Agent Runbook Studio</h3>
        <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">可恢复的 DAG 执行：领域节点产生真实结果，人工审核会暂停任务，导出文件直接落盘。</p>
      </div>

      <div className="grid min-w-0 gap-3 [@container(min-width:42rem)]:grid-cols-3">
        <label className="min-w-0 space-y-1 text-xs">{zh ? '预设模板' : 'Template'}
          <select aria-label="Runbook 模板" className={inputClass} value={templateId} onChange={(event) => loadTemplate(event.target.value)}>{RUNBOOK_TEMPLATES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        </label>
        <label className="min-w-0 space-y-1 text-xs">{zh ? '运行名称' : 'Run title'}
          <input aria-label="Runbook 名称" className={inputClass} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="min-w-0 space-y-1 text-xs">{zh ? '默认模型（未绑定节点）' : 'Default model'}
          <select aria-label="Runbook 默认模型" className={inputClass} value={defaultModelId} onChange={(event) => setDefaultModelId(event.target.value)}><option value="">{zh ? '不绑定（研究仅用证据摘录）' : 'Unbound'}</option>{chatModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select>
        </label>
      </div>
      <p className="rounded-lg bg-stone-50 p-3 text-xs text-stone-500 dark:bg-slate-900/50 dark:text-slate-400">{template.description}</p>

      <div className="grid min-w-0 gap-4 [@container(min-width:52rem)]:grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)]">
        <div className="min-w-0 space-y-3">
          <label className="block space-y-1 text-xs font-medium">{zh ? '步骤 JSON（八类节点与节点配置）' : 'Steps JSON'}
            <textarea aria-label="Runbook 步骤 JSON" className={`${inputClass} min-h-80 font-mono text-xs leading-5`} spellCheck={false} value={stepsText} onChange={(event) => setStepsText(event.target.value)} />
          </label>
          {parsed.error ? <p role="alert" className="text-xs text-rose-600">{parsed.error}</p> : null}
          <p className="break-words text-[11px] leading-5 text-stone-400 [overflow-wrap:anywhere]">插值：<code>{'{{variables.name}}'}</code>、<code>{'{name}'}</code>、<code>{'{{steps.stepId.output}}'}</code>、<code>{'{{steps.stepId.data.path}}'}</code>。步骤引用会自动成为 DAG 依赖。</p>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
            <h4 className="text-xs font-medium">{zh ? '依赖与模型绑定' : 'Dependencies & models'}</h4>
            <div className="mt-2 max-h-80 space-y-2 overflow-auto">{parsed.steps?.map((step, index) => <details key={`${step.id}-${index}`} className="rounded border border-stone-100 p-2 dark:border-slate-800">
              <summary className="cursor-pointer text-xs">{step.title || step.id} · {step.kind}</summary>
              <div className="mt-2 space-y-2">
                {modelStepKinds.has(step.kind) ? <select aria-label={`步骤模型 ${step.id}`} className={inputClass} value={step.modelId ?? ''} onChange={(event) => updateSteps((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, modelId: event.target.value || undefined } : item))}>
                  <option value="">{step.kind === 'research' ? '证据摘录 / 使用默认模型' : '使用默认模型'}</option>
                  {chatModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
                </select> : null}
                <fieldset className="space-y-1"><legend className="text-[11px] text-stone-400">dependsOn</legend>{parsed.steps?.filter((candidate) => candidate.id !== step.id).map((candidate) => <label key={candidate.id} className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={step.dependsOn?.includes(candidate.id) ?? false} onChange={(event) => updateSteps((current) => current.map((item, itemIndex) => {
                  if (itemIndex !== index) return item;
                  const dependencies = new Set(item.dependsOn ?? []);
                  if (event.target.checked) dependencies.add(candidate.id); else dependencies.delete(candidate.id);
                  return { ...item, dependsOn: [...dependencies] };
                }))} />{candidate.title || candidate.id} <span className="text-stone-400">{candidate.id}</span></label>)}</fieldset>
              </div>
            </details>)}</div>
          </div>
          <label className="block space-y-1 text-xs">{zh ? '并行批次上限（1–8）' : 'Parallel batch limit'}
            <input aria-label="Runbook 并行度" type="number" min={1} max={8} className={inputClass} value={maxParallel} onChange={(event) => setMaxParallel(Number(event.target.value))} />
          </label>
        </div>
      </div>

      <div className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
        <h4 className="text-xs font-medium">{zh ? '变量' : 'Variables'}</h4>
        <div className="mt-2 grid min-w-0 gap-3 [@container(min-width:36rem)]:grid-cols-2">{variableNames.map((name) => {
          const definition = template.variables.find((variable) => variable.name === name);
          const referenced = referencedVariables.includes(name);
          return <label key={name} className="min-w-0 space-y-1 text-xs"><span className="flex items-center gap-1">{definition?.label ?? name}{definition?.required || referenced ? <span className="text-rose-500">*</span> : null}{!referenced ? <button type="button" aria-label={`删除变量 ${name}`} className="ml-auto text-rose-500" onClick={() => setVariables((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== name)))}><FiTrash2 /></button> : null}</span>{definition?.multiline ? <textarea aria-label={`变量 ${name}`} className={inputClass} rows={3} placeholder={definition?.placeholder ?? name} value={variables[name] ?? ''} onChange={(event) => setVariables((current) => ({ ...current, [name]: event.target.value }))} /> : <input aria-label={`变量 ${name}`} className={inputClass} placeholder={definition?.placeholder ?? name} value={variables[name] ?? ''} onChange={(event) => setVariables((current) => ({ ...current, [name]: event.target.value }))} />}</label>;
        })}</div>
        <div className="mt-3 flex flex-wrap items-start gap-2"><input aria-label="新变量名" className={`${inputClass} flex-1 basis-40`} placeholder={zh ? '新变量名' : 'New variable name'} value={newVariableName} onChange={(event) => setNewVariableName(event.target.value)} /><button type="button" className={buttonClass} onClick={() => { const name = newVariableName.trim(); if (!name) return; setVariables((current) => ({ ...current, [name]: current[name] ?? '' })); setNewVariableName(''); }}><FiPlus />{zh ? '添加' : 'Add'}</button></div>
      </div>

      {error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p> : null}
      <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40" disabled={busy || !parsed.steps} onClick={start}><FiPlay />{zh ? '启动 Runbook' : 'Start Runbook'}</button>

      <div className="space-y-3 border-t border-stone-200 pt-4 dark:border-slate-700">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <label className="min-w-0 flex-1 basis-64 space-y-1 text-xs">{zh ? '运行记录与节点产物' : 'Runs, outputs & artifacts'}
            <select aria-label="Runbook 运行记录" className={inputClass} value={selectedTask?.id ?? ''} onChange={(event) => setSelectedTaskId(event.target.value)}><option value="">{zh ? '暂无运行' : 'No runs'}</option>{runs.map((task) => <option key={task.id} value={task.id}>{task.title} · {task.status}</option>)}</select>
          </label>
          {selectedTask ? <div className="flex flex-wrap gap-2">
            {['running', 'queued', 'awaiting_action'].includes(selectedTask.status) ? <button type="button" className={buttonClass} disabled={busy} onClick={() => void cancel(selectedTask)}><FiSquare />{zh ? '取消' : 'Cancel'}</button> : null}
            {['awaiting_action', 'failed', 'cancelled', 'interrupted'].includes(selectedTask.status) ? <button type="button" className={buttonClass} disabled={busy} onClick={() => void resume(selectedTask)}><FiRefreshCw />{selectedTask.status === 'awaiting_action' ? (zh ? '批准并继续' : 'Approve & resume') : (zh ? '从检查点恢复' : 'Resume')}</button> : null}
          </div> : null}
        </div>
        {selectedTask ? <>
          <div className="text-xs text-stone-500"><span className="font-medium text-stone-700 dark:text-slate-300">{selectedTask.status}</span> · {selectedTask.id}</div>
          {selectedTask.error ? <p className="text-xs text-rose-600">{selectedTask.error}</p> : null}
          <RunbookTaskDetails task={selectedTask} onOpenArtifact={(path) => { void api.openLocalFile({ path }).then((result) => { if (!result.ok) setError(result.error || '无法打开产物'); }); }} />
          {(selectedTask.result as { files?: Array<{ path: string; name: string }> } | undefined)?.files?.length ? <div className="flex items-center gap-2 text-xs text-emerald-600"><FiDownload />已生成 {(selectedTask.result as { files: unknown[] }).files.length} 个可打开产物</div> : null}
        </> : <p className="text-xs text-stone-400">启动后可在这里审核节点、查看真实领域结果与产物，并取消或恢复任务。</p>}
      </div>
    </section>
  );
};
