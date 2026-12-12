import React, { useMemo, useState } from 'react';
import {
  FiChevronDown,
  FiChevronUp,
  FiEdit2,
  FiFileText,
  FiPlus,
  FiSearch,
  FiStar,
  FiTrash2,
  FiX,
} from 'react-icons/fi';
import { confirmDestructive } from '../../store/confirmStore';
import { useModelStore } from '../../store/modelStore';
import {
  DEFAULT_PROMPT_TEMPLATE_BINDING,
  resolveTemplateVariables,
  searchPromptTemplates,
  usePromptTemplateStore,
} from '../../features/templates';
import { useTemplateI18n } from '../../features/templates/i18n';
import { WorkflowStepsEditor } from '../../features/workflows/WorkflowStepsEditor';
import { validateWorkflowSteps, type WorkflowStep } from '../../features/workflows/types';
import type {
  PromptTemplate,
  PromptTemplateBinding,
  PromptTemplateKnowledgeMode,
  PromptTemplateOutputFormat,
  PromptTemplateVariable,
} from '../../features/templates';

interface TemplateEditor {
  name: string;
  body: string;
  tagsText: string;
  favorite: boolean;
  variables: PromptTemplateVariable[];
  binding: PromptTemplateBinding;
  steps: WorkflowStep[];
}

const emptyEditor = (): TemplateEditor => ({
  name: '',
  body: '',
  tagsText: '',
  favorite: false,
  variables: [],
  binding: { ...DEFAULT_PROMPT_TEMPLATE_BINDING },
  steps: [],
});

const inputClass =
  'w-full min-w-0 max-w-full rounded-lg border border-stone-300/60 bg-stone-50/90 px-2.5 py-1.5 text-xs text-stone-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100';
const labelClass = 'mb-1 block text-[11px] font-medium text-stone-600 dark:text-slate-400';
const secondaryButton =
  'rounded-lg border border-stone-300/60 px-2.5 py-1.5 text-xs text-stone-600 dark:text-slate-300 hover:bg-stone-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800';

export interface TemplateSettingsSectionProps {
  cardShell: string;
}

/** 设置中的模板库：CRUD、收藏、搜索、变量和发送绑定编辑。 */
export const TemplateSettingsSection: React.FC<TemplateSettingsSectionProps> = ({ cardShell }) => {
  const { t } = useTemplateI18n();
  const templates = usePromptTemplateStore((state) => state.templates);
  const createTemplate = usePromptTemplateStore((state) => state.createTemplate);
  const updateTemplate = usePromptTemplateStore((state) => state.updateTemplate);
  const deleteTemplate = usePromptTemplateStore((state) => state.deleteTemplate);
  const toggleFavorite = usePromptTemplateStore((state) => state.toggleFavorite);
  const models = useModelStore((state) => state.models);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editor, setEditor] = useState<TemplateEditor>(emptyEditor);
  const [error, setError] = useState('');

  const chatModels = useMemo(() => models.filter((model) => model.isChatModel !== false), [models]);
  const filtered = useMemo(
    () =>
      searchPromptTemplates(
        favoritesOnly ? templates.filter((template) => template.favorite) : templates,
        query,
      ).sort(
        (a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt,
      ),
    [templates, favoritesOnly, query],
  );

  const openNew = () => {
    setEditingId(null);
    setEditor(emptyEditor());
    setError('');
    setEditorOpen(true);
    setExpanded(true);
  };

  const openEdit = (template: PromptTemplate) => {
    setEditingId(template.id);
    setEditor({
      name: template.name,
      body: template.body,
      tagsText: template.tags.join(', '),
      favorite: template.favorite,
      variables: template.variables.map((variable) => ({ ...variable })),
      binding: { ...template.binding },
      steps: (template.steps ?? []).map((step) => ({ ...step })),
    });
    setError('');
    setEditorOpen(true);
  };

  const updateBinding = (patch: PromptTemplateBinding) => {
    setEditor((current) => ({
      ...current,
      binding: { ...current.binding, ...patch },
    }));
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editor.name.trim()) {
      setError(t('nameRequired'));
      return;
    }
    if (!editor.body.trim()) {
      setError(t('bodyRequired'));
      return;
    }
    if (editor.steps.length) {
      const workflowError = validateWorkflowSteps(editor.steps, models);
      if (workflowError) { setError(workflowError); return; }
    }
    const input = {
      name: editor.name.trim(),
      body: editor.body,
      tags: editor.tagsText.split(/[,，]/),
      favorite: editor.favorite,
      variables: editor.variables,
      binding: editor.binding,
      steps: editor.steps.length ? editor.steps : undefined,
    };
    if (editingId) updateTemplate(editingId, input);
    else createTemplate(input);
    setEditorOpen(false);
    setEditingId(null);
    setError('');
  };

  const remove = async (template: PromptTemplate) => {
    if (!(await confirmDestructive(t('confirmDelete', { name: template.name })))) return;
    deleteTemplate(template.id);
    if (editingId === template.id) {
      setEditorOpen(false);
      setEditingId(null);
    }
  };

  return (
    <section className={`${cardShell} min-w-0 shrink-0 [container-type:inline-size]`} aria-labelledby="settings-templates-heading">
      <div className="flex items-center justify-between gap-2 border-b border-stone-300/38 px-3 py-2.5 dark:border-white/10">
        <div className="flex min-w-0 items-center gap-2">
          <FiFileText className="shrink-0 text-primary-600 dark:text-primary-400" size={16} aria-hidden />
          <h2 id="settings-templates-heading" className="text-sm font-semibold text-stone-800 dark:text-white">
            {t('library')}
          </h2>
          <span className="rounded-full bg-stone-200/70 px-1.5 py-0.5 text-[9px] text-stone-500 dark:text-slate-400 dark:bg-slate-800 dark:text-slate-400">{templates.length}</span>
        </div>
        <button
          type="button"
          aria-label={t('library')}
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="rounded-lg p-1.5 text-stone-500 dark:text-slate-400 hover:bg-stone-200/65 dark:hover:bg-white/10"
        >
          {expanded ? <FiChevronUp size={18} /> : <FiChevronDown size={18} />}
        </button>
      </div>
      {expanded ? (
        <div className="min-w-0 space-y-3 px-3 pb-3 pt-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 basis-full [@container(min-width:30rem)]:basis-0">
              <FiSearch size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 dark:text-slate-500" aria-hidden />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('search')}
                aria-label={t('search')}
                className={`${inputClass} pl-7`}
              />
            </div>
            <button
              type="button"
              aria-pressed={favoritesOnly}
              onClick={() => setFavoritesOnly((value) => !value)}
              className={`${secondaryButton} flex items-center gap-1 ${favoritesOnly ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' : ''}`}
            >
              <FiStar size={12} fill={favoritesOnly ? 'currentColor' : 'none'} aria-hidden />
              {t('favorites')}
            </button>
            <button type="button" onClick={openNew} className="flex shrink-0 items-center gap-1 rounded-lg bg-primary-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-primary-700">
              <FiPlus size={12} aria-hidden />
              {t('newTemplate')}
            </button>
          </div>

          {editorOpen ? (
            <form onSubmit={save} className="min-w-0 space-y-3 rounded-xl border border-primary-500/20 bg-primary-500/[0.035] p-3 dark:border-primary-400/20 dark:bg-primary-500/[0.06]">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-stone-800 dark:text-slate-100">
                  {editingId ? t('editTemplate') : t('newTemplate')}
                </h3>
                <button type="button" aria-label={t('close')} onClick={() => setEditorOpen(false)} className="rounded p-1 text-stone-400 dark:text-slate-500 hover:bg-stone-200/60 dark:hover:bg-slate-800">
                  <FiX size={14} />
                </button>
              </div>
              <div className="grid min-w-0 gap-3 [@container(min-width:28rem)]:grid-cols-2">
                <label className="min-w-0">
                  <span className={labelClass}>{t('name')}</span>
                  <input aria-label={t('name')} value={editor.name} onChange={(event) => setEditor((current) => ({ ...current, name: event.target.value }))} className={inputClass} />
                </label>
                <label className="min-w-0">
                  <span className={labelClass}>{t('tags')}</span>
                  <input aria-label={t('tags')} value={editor.tagsText} onChange={(event) => setEditor((current) => ({ ...current, tagsText: event.target.value }))} placeholder={t('tagsPlaceholder')} className={inputClass} />
                </label>
              </div>
              <label className="block">
                <span className={labelClass}>{t('body')}</span>
                <textarea
                  aria-label={t('body')}
                  value={editor.body}
                  onChange={(event) => {
                    const body = event.target.value;
                    setEditor((current) => ({
                      ...current,
                      body,
                      variables: resolveTemplateVariables(body, current.variables),
                    }));
                  }}
                  rows={5}
                  className={`${inputClass} resize-y font-mono leading-relaxed`}
                />
              </label>

              <WorkflowStepsEditor steps={editor.steps} models={models} onChange={(steps) => setEditor((current) => ({ ...current, steps }))} />

              <fieldset className="min-w-0 rounded-lg border border-stone-300/40 p-2.5 dark:border-slate-700">
                <legend className="px-1 text-[10px] font-medium text-stone-600 dark:text-slate-400">{t('variables')}</legend>
                {editor.variables.length === 0 ? (
                  <p className="text-[10px] leading-relaxed text-stone-400 dark:text-slate-500">{t('noVariables')}</p>
                ) : (
                  <div className="space-y-2">
                    {editor.variables.map((variable, index) => (
                      <div key={variable.name} className="grid min-w-0 items-end gap-2 [@container(min-width:32rem)]:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                        <div className="min-w-0 break-words pb-1.5 text-xs font-medium text-stone-700 dark:text-slate-300">{variable.name}</div>
                        <label className="flex items-center gap-1.5 pb-1.5 text-[10px] text-stone-600 dark:text-slate-400">
                          <input
                            type="checkbox"
                            checked={variable.required}
                            aria-label={`${variable.name} ${t('required')}`}
                            onChange={(event) => setEditor((current) => ({
                              ...current,
                              variables: current.variables.map((item, itemIndex) => itemIndex === index ? { ...item, required: event.target.checked } : item),
                            }))}
                          />
                          {t('required')}
                        </label>
                        <input
                          aria-label={`${variable.name} ${t('defaultValue')}`}
                          value={variable.defaultValue ?? ''}
                          placeholder={t('defaultValue')}
                          onChange={(event) => setEditor((current) => ({
                            ...current,
                            variables: current.variables.map((item, itemIndex) => itemIndex === index ? { ...item, defaultValue: event.target.value } : item),
                          }))}
                          className={inputClass}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </fieldset>

              <div className="grid min-w-0 gap-3 [@container(min-width:36rem)]:grid-cols-3">
                <label className="min-w-0">
                  <span className={labelClass}>{t('modelBinding')}</span>
                  <select aria-label={t('modelBinding')} value={editor.binding.modelId ?? ''} onChange={(event) => updateBinding({ modelId: event.target.value || undefined })} className={inputClass}>
                    <option value="">{t('followModel')}</option>
                    {editor.binding.modelId && !chatModels.some((model) => model.id === editor.binding.modelId) ? <option value={editor.binding.modelId}>{editor.binding.modelId}</option> : null}
                    {chatModels.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
                  </select>
                </label>
                <label className="min-w-0">
                  <span className={labelClass}>{t('knowledgeBinding')}</span>
                  <select aria-label={t('knowledgeBinding')} value={editor.binding.knowledgeMode ?? 'off'} onChange={(event) => updateBinding({ knowledgeMode: event.target.value as PromptTemplateKnowledgeMode })} className={inputClass}>
                    <option value="off">{t('knowledgeOff')}</option>
                    <option value="workspace">{t('knowledgeWorkspace')}</option>
                    <option value="vector">{t('knowledgeVector')}</option>
                  </select>
                </label>
                <label className="min-w-0">
                  <span className={labelClass}>{t('outputFormat')}</span>
                  <select aria-label={t('outputFormat')} value={editor.binding.outputFormat ?? 'markdown'} onChange={(event) => updateBinding({ outputFormat: event.target.value as PromptTemplateOutputFormat })} className={inputClass}>
                    <option value="markdown">{t('markdown')}</option>
                    <option value="text">{t('text')}</option>
                    <option value="json">{t('json')}</option>
                  </select>
                </label>
              </div>
              {editor.binding.knowledgeMode && editor.binding.knowledgeMode !== 'off' ? (
                <label className="block">
                  <span className={labelClass}>{t('knowledgeRoot')}</span>
                  <input aria-label={t('knowledgeRoot')} value={editor.binding.knowledgeRootPath ?? ''} onChange={(event) => updateBinding({ knowledgeRootPath: event.target.value })} className={inputClass} />
                </label>
              ) : null}
              <label className="flex items-center gap-2 text-xs text-stone-600 dark:text-slate-300">
                <input type="checkbox" checked={editor.favorite} onChange={(event) => setEditor((current) => ({ ...current, favorite: event.target.checked }))} />
                {t('favorite')}
              </label>
              {error ? <p role="alert" className="text-xs text-red-600 dark:text-red-300">{error}</p> : null}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setEditorOpen(false)} className={secondaryButton}>{t('cancel')}</button>
                <button type="submit" className="rounded-lg bg-primary-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-700">{t('save')}</button>
              </div>
            </form>
          ) : null}

          <div className="space-y-2">
            {filtered.length === 0 ? (
              <p className="py-5 text-center text-xs text-stone-400 dark:text-slate-500">{templates.length === 0 ? t('empty') : t('noResults')}</p>
            ) : (
              filtered.map((template) => (
                <article key={template.id} className="rounded-xl border border-stone-300/40 bg-stone-50/60 p-2.5 dark:border-slate-700 dark:bg-slate-800/40">
                  <div className="flex items-start gap-2">
                    <button type="button" aria-label={template.favorite ? t('unfavorite') : t('favorite')} onClick={() => toggleFavorite(template.id)} className={`mt-0.5 rounded p-1 ${template.favorite ? 'text-amber-500' : 'text-stone-400 dark:text-slate-500 hover:bg-stone-200/60 dark:hover:bg-slate-700'}`}>
                      <FiStar size={13} fill={template.favorite ? 'currentColor' : 'none'} aria-hidden />
                    </button>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-xs font-medium text-stone-800 dark:text-slate-100">{template.name}</h3>
                      <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[10px] leading-relaxed text-stone-500 dark:text-slate-400">{template.body}</p>
                      {template.tags.length > 0 ? <p className="mt-1 truncate text-[9px] text-primary-600/80 dark:text-primary-300/75">{template.tags.join(' · ')}</p> : null}
                    </div>
                    <button type="button" aria-label={`${t('edit')} ${template.name}`} onClick={() => openEdit(template)} className="rounded p-1 text-stone-400 dark:text-slate-500 hover:bg-stone-200/60 hover:text-stone-700 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-slate-200"><FiEdit2 size={13} /></button>
                    <button type="button" aria-label={`${t('delete')} ${template.name}`} onClick={() => void remove(template)} className="rounded p-1 text-stone-400 dark:text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-300"><FiTrash2 size={13} /></button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
};
