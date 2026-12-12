import React, { useEffect, useMemo, useState } from 'react';
import { FiFileText, FiSearch, FiStar, FiX } from 'react-icons/fi';
import { useTemplateI18n } from './i18n';
import { searchPromptTemplates } from './search';
import { usePromptTemplateStore } from './store';
import type { PromptTemplate } from './types';

export interface TemplatePickerDialogProps {
  open: boolean;
  onClose: () => void;
  onSelect: (template: PromptTemplate) => void;
}

export const TemplatePickerDialog: React.FC<TemplatePickerDialogProps> = ({
  open,
  onClose,
  onSelect,
}) => {
  const { t } = useTemplateI18n();
  const templates = usePromptTemplateStore((state) => state.templates);
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setFavoritesOnly(false);
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open, onClose]);

  const filtered = useMemo(
    () =>
      searchPromptTemplates(
        favoritesOnly ? templates.filter((template) => template.favorite) : templates,
        query,
      ).sort(
        (a, b) =>
          Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt,
      ),
    [templates, query, favoritesOnly],
  );

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-stone-950/25 p-4 pt-[12vh] backdrop-blur-[2px] dark:bg-black/50"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="template-picker-title"
        className="flex max-h-[min(32rem,72vh)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-stone-300/70 bg-white shadow-2xl dark:border-slate-600 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-slate-700">
          <h2 id="template-picker-title" className="flex items-center gap-2 text-sm font-semibold text-stone-800 dark:text-slate-100">
            <FiFileText className="text-primary-500" aria-hidden />
            {t('pickerTitle')}
          </h2>
          <button type="button" onClick={onClose} aria-label={t('close')} className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:hover:bg-slate-800 dark:hover:text-slate-200">
            <FiX size={16} />
          </button>
        </div>
        <div className="flex items-center gap-2 border-b border-stone-200 px-3 py-2 dark:border-slate-700">
          <FiSearch size={14} className="ml-1 shrink-0 text-stone-400" aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('search')}
            aria-label={t('search')}
            className="min-w-0 flex-1 bg-transparent px-1 py-1 text-sm text-stone-800 placeholder-stone-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="button"
            aria-pressed={favoritesOnly}
            onClick={() => setFavoritesOnly((value) => !value)}
            className={`flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] ${favoritesOnly ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' : 'text-stone-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800'}`}
          >
            <FiStar size={12} fill={favoritesOnly ? 'currentColor' : 'none'} aria-hidden />
            {t('favorites')}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-4 py-10 text-center text-xs text-stone-500 dark:text-slate-400">
              {templates.length === 0 ? t('empty') : t('noResults')}
            </p>
          ) : (
            filtered.map((template) => (
              <button
                key={template.id}
                type="button"
                onClick={() => onSelect(template)}
                className="group flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-primary-500/8 dark:hover:bg-primary-500/12"
              >
                <FiFileText size={15} className="mt-0.5 shrink-0 text-stone-400 group-hover:text-primary-500" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-medium text-stone-800 dark:text-slate-100">{template.name}</span>
                    {template.favorite ? <FiStar size={11} className="shrink-0 text-amber-500" fill="currentColor" aria-label={t('favorites')} /> : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-stone-500 dark:text-slate-400">{template.body}</span>
                  {template.tags.length > 0 ? (
                    <span className="mt-1 block truncate text-[10px] text-primary-600/80 dark:text-primary-300/80">{template.tags.join(' · ')}</span>
                  ) : null}
                </span>
              </button>
            ))
          )}
        </div>
        <p className="border-t border-stone-200 px-4 py-2 text-[10px] text-stone-400 dark:border-slate-700 dark:text-slate-500">
          {t('variableDescription')}
        </p>
      </div>
    </div>
  );
};
