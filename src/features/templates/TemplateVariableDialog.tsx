import React, { useEffect, useMemo, useState } from 'react';
import { FiX } from 'react-icons/fi';
import { useTemplateI18n } from './i18n';
import { validatePromptTemplate } from './template';
import type { PromptTemplate, PromptTemplateValues } from './types';

export interface TemplateVariableDialogProps {
  template: PromptTemplate | null;
  onCancel: () => void;
  onApply: (values: PromptTemplateValues) => void;
}

const inputClass =
  'w-full rounded-lg border border-stone-300/70 bg-stone-50 px-3 py-2 text-sm text-stone-800 focus:outline-none focus:ring-2 focus:ring-primary-500/60 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100';
const buttonClass =
  'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/60';

/** Composer 与 ⌘K 共用的变量填写弹窗。 */
export const TemplateVariableDialog: React.FC<TemplateVariableDialogProps> = ({
  template,
  onCancel,
  onApply,
}) => {
  const { t } = useTemplateI18n();
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!template) return;
    setValues(
      Object.fromEntries(
        template.variables.map((variable) => [variable.name, variable.defaultValue ?? '']),
      ),
    );
    setSubmitted(false);
  }, [template]);

  useEffect(() => {
    if (!template) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [template, onCancel]);

  const validation = useMemo(
    () => (template ? validatePromptTemplate(template, values) : null),
    [template, values],
  );
  if (!template) return null;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!validatePromptTemplate(template, values).valid) return;
    onApply(values);
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-stone-950/30 p-4 backdrop-blur-[2px] dark:bg-black/55"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="template-variable-dialog-title"
        className="w-full max-w-md overflow-hidden rounded-2xl border border-stone-300/70 bg-white shadow-2xl dark:border-slate-600 dark:bg-slate-900"
      >
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-4 py-3 dark:border-slate-700">
          <div>
            <h2 id="template-variable-dialog-title" className="text-sm font-semibold text-stone-800 dark:text-slate-100">
              {t('variableTitle', { name: template.name })}
            </h2>
            <p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">
              {t('variableDescription')}
            </p>
          </div>
          <button type="button" onClick={onCancel} aria-label={t('close')} className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200">
            <FiX size={16} />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3 px-4 py-4">
          {template.variables.map((variable, index) => {
            const missing = submitted && validation?.missingVariables.includes(variable.name);
            return (
              <label key={variable.name} className="block">
                <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-stone-700 dark:text-slate-300">
                  <span>{variable.name}</span>
                  <span className={variable.required ? 'text-red-500' : 'text-stone-400'}>
                    {variable.required ? t('required') : t('optional')}
                  </span>
                </span>
                <input
                  autoFocus={index === 0}
                  value={values[variable.name] ?? ''}
                  onChange={(event) =>
                    setValues((current) => ({ ...current, [variable.name]: event.target.value }))
                  }
                  placeholder={variable.defaultValue}
                  aria-label={variable.name}
                  aria-invalid={missing || undefined}
                  aria-required={variable.required}
                  className={`${inputClass} ${missing ? 'border-red-400 ring-1 ring-red-300/60' : ''}`}
                />
              </label>
            );
          })}
          {submitted && validation && !validation.valid ? (
            <p role="alert" className="text-xs text-red-600 dark:text-red-300">
              {t('required')}: {validation.missingVariables.join('、')}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onCancel} className={`${buttonClass} border border-stone-300 text-stone-600 hover:bg-stone-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800`}>
              {t('cancel')}
            </button>
            <button type="submit" className={`${buttonClass} bg-primary-600 text-white hover:bg-primary-700`}>
              {t('apply')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
