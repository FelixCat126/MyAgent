import React, { useEffect, useMemo, useState } from 'react';
import { FiGitBranch, FiPlay } from 'react-icons/fi';
import { usePromptTemplateStore } from '../templates/store';
import { extractVariables } from '../templates/template';
import { useModelStore } from '../../store/modelStore';
import { resolveModelConnection } from '../../store/connectionStore';
import { useSettingStore } from '../../store/settingStore';
import { estimateWorkflow } from './types';

const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-900';

export const WorkflowStudio: React.FC<{ onStarted?: () => void }> = ({ onStarted }) => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const templates = usePromptTemplateStore((state) => state.templates).filter((template) => template.steps?.length);
  const models = useModelStore((state) => state.models);
  const [templateId, setTemplateId] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [defaultModelId, setDefaultModelId] = useState('');
  const [compareIds, setCompareIds] = useState<string[]>([]);
  useEffect(() => {
    if (!defaultModelId && models[0]) setDefaultModelId(models[0].id);
    if (!compareIds.length) setCompareIds(models.slice(0, 2).map((model) => model.id));
  }, [models]);
  const template = templates.find((item) => item.id === templateId) ?? templates[0];
  const steps = useMemo(() => template?.steps ?? [], [template]);
  const effectiveSteps = useMemo(() => steps.map((step) => ({
    ...step,
    ...((step.kind === 'model' || step.kind === 'judge') && !step.modelId ? { modelId: defaultModelId } : {}),
    ...(step.kind === 'compare' && !(step.candidateModelIds?.length) ? { candidateModelIds: compareIds } : {}),
  })), [steps, defaultModelId, compareIds]);
  const estimate = useMemo(() => estimateWorkflow(effectiveSteps, models), [effectiveSteps, models]);
  const variables = useMemo(() => {
    const names = new Set<string>();
    for (const step of steps) for (const name of extractVariables(step.prompt ?? '')) if (!name.startsWith('steps.')) names.add(name);
    return [...names].map((name) => ({ name, required: template?.variables.find((item) => item.name === name)?.required ?? true, defaultValue: template?.variables.find((item) => item.name === name)?.defaultValue }));
  }, [steps, template]);

  const start = async () => {
    if (!template) return;
    const missing = variables.filter((variable) => variable.required && !(values[variable.name] ?? variable.defaultValue ?? '').trim());
    if (missing.length) { setError(`${zh ? '请填写变量' : 'Required variables'}: ${missing.map((item) => item.name).join('、')}`); return; }
    setError(''); setNotice('');
    try {
      const resolvedValues = Object.fromEntries(variables.map((variable) => [variable.name, values[variable.name] ?? variable.defaultValue ?? '']));
      const ids = new Set(effectiveSteps.flatMap((step) => [step.modelId, ...(step.candidateModelIds ?? [])].filter((id): id is string => Boolean(id))));
      const requiredModels = models.filter((model) => ids.has(model.id)).map(resolveModelConnection);
      const result = await window.electron.startWorkflow({ templateId: template.id, title: template.name, steps: effectiveSteps, variables: resolvedValues, models: requiredModels });
      setNotice(`${zh ? '工作流已启动' : 'Workflow started'}: ${result.taskId}`);
      onStarted?.();
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  return (
    <div className="space-y-4" data-testid="workflow-studio">
      <div><h3 className="flex items-center gap-2 font-medium"><FiGitBranch />{zh ? '多步骤工作流' : 'Multi-step workflows'}</h3><p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '模型 → 对比 → Judge → 人工审核 → 导出，逐步保存检查点。' : 'Model → compare → judge → review → export, with a checkpoint after every step.'}</p></div>
      {!templates.length ? <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:text-slate-400 dark:border-slate-700">{zh ? '请先在设置 → 模板库中为模板添加工作流步骤。' : 'Add workflow steps to a template in Settings → Prompt templates first.'}<button type="button" className="ml-2 text-primary-600 underline" onClick={() => window.dispatchEvent(new CustomEvent('myagent-open-settings'))}>{zh ? '打开设置' : 'Open settings'}</button></div> : <>
        <label className="block space-y-1 text-xs"><span>{zh ? '工作流模板' : 'Workflow template'}</span><select className={inputClass} value={template?.id ?? ''} onChange={(event) => { setTemplateId(event.target.value); setValues({}); }}>{templates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <div className="rounded-xl border border-stone-200 p-3 dark:border-slate-700"><p className="text-xs font-medium">{zh ? '执行计划' : 'Execution plan'}</p><ol className="mt-2 space-y-1 text-xs text-stone-600 dark:text-slate-300">{steps.map((step, index) => <li key={step.id}>{index + 1}. {step.title} · {step.kind}{step.enabled === false ? ` · ${zh ? '已禁用' : 'Disabled'}` : ''}{step.dependsOn?.length ? ` · ${zh ? '依赖' : 'Depends on'} ${step.dependsOn.join('、')}` : ''}</li>)}</ol><p className="mt-3 text-xs text-stone-500 dark:text-slate-400">{zh ? '模型调用' : 'Model calls'}: {estimate.modelCalls}{Object.entries(estimate.perRequestCosts).map(([currency, cost]) => ` · ${zh ? '已知最低费用' : 'Known minimum'} ${currency} ${cost.toFixed(6)}`)}{estimate.usesUsageBasedPricing ? ` · ${zh ? 'Token 费用按实际用量另计' : 'Token costs are calculated from actual usage'}` : ''}</p></div>
        <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs"><span>{zh ? '未绑定步骤的默认模型' : 'Default model for unbound steps'}</span><select className={inputClass} value={defaultModelId} onChange={(event) => setDefaultModelId(event.target.value)}>{models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select></label>{steps.some((step) => step.kind === 'compare') ? <label className="space-y-1 text-xs"><span>{zh ? '默认对比模型' : 'Default comparison models'}</span><select multiple size={3} className={inputClass} value={compareIds} onChange={(event) => setCompareIds([...event.target.selectedOptions].map((option) => option.value))}>{models.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select></label> : null}</div>
        {variables.length ? <div className="grid gap-3 sm:grid-cols-2">{variables.map((variable) => <label key={variable.name} className="space-y-1 text-xs"><span>{variable.name}{variable.required ? ' *' : ''}</span><input className={inputClass} value={values[variable.name] ?? variable.defaultValue ?? ''} placeholder={variable.defaultValue} onChange={(event) => setValues((current) => ({ ...current, [variable.name]: event.target.value }))}/></label>)}</div> : null}
        {error ? <p role="alert" className="text-xs text-rose-600">{error}</p> : null}{notice ? <p role="status" className="text-xs text-emerald-600">{notice}</p> : null}
        <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-xs font-semibold text-white" onClick={() => void start()}><FiPlay />{zh ? '预览无误，开始运行' : 'Start workflow'}</button>
      </>}
    </div>
  );
};
