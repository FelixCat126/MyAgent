import React from 'react';
import { FiPlus, FiTrash2 } from 'react-icons/fi';
import type { ModelConfig } from '../../types';
import type { DocumentFormat } from '../../types/document';
import { useI18n } from '../../hooks/useI18n';
import type { WorkflowStep, WorkflowStepKind } from './types';

const formats: DocumentFormat[] = ['md', 'txt', 'csv', 'docx', 'xlsx', 'pdf'];
const kinds: WorkflowStepKind[] = ['model', 'compare', 'judge', 'review', 'export'];
const inputClass = 'w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900';

export const WorkflowStepsEditor: React.FC<{
  steps: WorkflowStep[];
  models: ModelConfig[];
  onChange: (steps: WorkflowStep[]) => void;
}> = ({ steps, models, onChange }) => {
  const { locale } = useI18n();
  const zh = locale !== 'en';
  const chatModels = models.filter((model) => model.isChatModel !== false);
  const update = (index: number, patch: Partial<WorkflowStep>) => onChange(steps.map((step, i) => i === index ? { ...step, ...patch } : step));
  const add = () => {
    const id = `step-${Date.now().toString(36)}`;
    onChange([...steps, { id, title: zh ? `步骤 ${steps.length + 1}` : `Step ${steps.length + 1}`, kind: 'model', modelId: chatModels[0]?.id, prompt: '' }]);
  };
  return (
    <fieldset className="rounded-lg border border-stone-300/40 p-2.5 dark:border-slate-700" data-testid="workflow-steps-editor">
      <legend className="px-1 text-[11px] font-medium text-stone-600 dark:text-slate-400">{zh ? '多步骤工作流（可选）' : 'Multi-step workflow (optional)'}</legend>
      <p className="mb-2 text-[11px] text-stone-400 dark:text-slate-500">{zh ? '支持 model / compare / judge / review / export；可用 {变量} 与 {{steps.步骤ID.output}}。' : 'Use model / compare / judge / review / export with {variables} and {{steps.stepId.output}}.'}</p>
      <div className="space-y-3">{steps.map((step, index) => <div key={step.id} className="space-y-2 rounded-lg border border-stone-200 p-2.5 dark:border-slate-700">
        <div className="flex items-center gap-2"><span className="text-[11px] text-stone-400 dark:text-slate-500">{index + 1}. {step.id}</span><button type="button" aria-label={`${zh ? '删除步骤' : 'Remove step'} ${step.id}`} className="ml-auto rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30" onClick={() => onChange(steps.filter((_, i) => i !== index))}><FiTrash2 size={12} /></button></div>
        <div className="grid gap-2 sm:grid-cols-2"><input aria-label={`${zh ? '步骤名称' : 'Step title'} ${index + 1}`} className={inputClass} value={step.title} onChange={(event) => update(index, { title: event.target.value })}/><select aria-label={`${zh ? '步骤类型' : 'Step kind'} ${index + 1}`} className={inputClass} value={step.kind} onChange={(event) => update(index, { kind: event.target.value as WorkflowStepKind })}>{kinds.map((kind) => <option key={kind}>{kind}</option>)}</select></div>
        <label className="flex items-center gap-2 text-xs text-stone-600 dark:text-slate-300"><input type="checkbox" checked={step.enabled !== false} onChange={(event) => update(index, { enabled: event.target.checked ? undefined : false })} />{zh ? '启用此步骤' : 'Enable step'}</label>
        <details className="rounded-lg border border-stone-200 p-2 dark:border-slate-700"><summary className="cursor-pointer text-[11px] text-stone-500 dark:text-slate-400">{zh ? '依赖与执行条件' : 'Dependencies & condition'}</summary><div className="mt-2 grid gap-2 sm:grid-cols-2"><label className="text-[11px] text-stone-500 dark:text-slate-400">{zh ? '依赖步骤（可多选）' : 'Dependencies'}<select multiple size={3} className={`${inputClass} mt-1`} value={step.dependsOn ?? []} onChange={(event) => update(index, { dependsOn: [...event.target.selectedOptions].map((option) => option.value) })}>{steps.slice(0, index).map((source) => <option key={source.id} value={source.id}>{source.title} · {source.id}</option>)}</select></label><label className="text-[11px] text-stone-500 dark:text-slate-400">{zh ? '条件来源与期望文本' : 'Condition source & expected text'}<select className={`${inputClass} mt-1`} value={step.condition?.sourceStepId ?? ''} onChange={(event) => update(index, { condition: event.target.value ? { sourceStepId: event.target.value, equals: step.condition?.equals } : undefined })}><option value="">{zh ? '无条件' : 'No condition'}</option>{steps.slice(0, index).map((source) => <option key={source.id} value={source.id}>{source.title} · {source.id}</option>)}</select>{step.condition ? <input aria-label={`${zh ? '条件期望文本' : 'Expected text'} ${index + 1}`} className={`${inputClass} mt-1`} value={step.condition.equals ?? ''} placeholder={zh ? '仅当来源文本等于…' : 'Run only when source equals…'} onChange={(event) => update(index, { condition: { ...step.condition!, equals: event.target.value } })}/> : null}</label></div></details>
        {step.kind !== 'review' && step.kind !== 'export' ? <textarea aria-label={`${zh ? '步骤提示词' : 'Step prompt'} ${index + 1}`} className={inputClass} rows={2} value={step.prompt ?? ''} placeholder="{变量} / {{steps.stepId.output}}" onChange={(event) => update(index, { prompt: event.target.value })}/> : null}
        {step.kind === 'model' || step.kind === 'judge' ? <select aria-label={`${zh ? '步骤模型' : 'Step model'} ${index + 1}`} className={inputClass} value={step.modelId ?? ''} onChange={(event) => update(index, { modelId: event.target.value || undefined })}><option value="">{zh ? '选择模型' : 'Select model'}</option>{chatModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select> : null}
        {step.kind === 'compare' ? <label className="block text-[11px] text-stone-500 dark:text-slate-400">{zh ? '候选模型（2–4 个，按住 ⌘/Ctrl 多选）' : 'Candidates (2–4)'}<select multiple size={4} aria-label={`${zh ? '候选模型' : 'Candidates'} ${index + 1}`} className={`${inputClass} mt-1`} value={step.candidateModelIds ?? []} onChange={(event) => update(index, { candidateModelIds: [...event.target.selectedOptions].map((option) => option.value) })}>{chatModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select></label> : null}
        {step.kind === 'export' ? <label className="block text-[11px] text-stone-500 dark:text-slate-400">{zh ? '导出格式（可多选）' : 'Export formats'}<select multiple size={formats.length} aria-label={`${zh ? '导出格式' : 'Formats'} ${index + 1}`} className={`${inputClass} mt-1`} value={step.formats ?? []} onChange={(event) => update(index, { formats: [...event.target.selectedOptions].map((option) => option.value as DocumentFormat) })}>{formats.map((format) => <option key={format}>{format}</option>)}</select></label> : null}
        {step.kind === 'judge' || step.kind === 'export' ? <select aria-label={`${zh ? '来源步骤' : 'Source step'} ${index + 1}`} className={inputClass} value={step.sourceStepId ?? ''} onChange={(event) => update(index, { sourceStepId: event.target.value || undefined })}><option value="">{zh ? '上一步输出' : 'Previous output'}</option>{steps.slice(0, index).map((source) => <option key={source.id} value={source.id}>{source.title} · {source.id}</option>)}</select> : null}
      </div>)}</div>
      <button type="button" className="mt-2 inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs dark:border-slate-600" onClick={add}><FiPlus size={12} />{zh ? '添加步骤' : 'Add step'}</button>
    </fieldset>
  );
};
