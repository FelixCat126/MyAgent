import React from 'react';
import { FiFileText, FiX } from 'react-icons/fi';
import { usePromptTemplateComposerStore } from './composer';
import { useTemplateI18n } from './i18n';

export interface TemplateComposerControlsProps {
  sessionId: string | null;
  disabled?: boolean;
  onOpen: () => void;
}

export const TemplateComposerControls: React.FC<TemplateComposerControlsProps> = ({
  sessionId,
  disabled,
  onOpen,
}) => {
  const { t } = useTemplateI18n();
  const active = usePromptTemplateComposerStore((state) =>
    sessionId ? state.bindings[sessionId] : undefined,
  );
  const clearBinding = usePromptTemplateComposerStore((state) => state.setBinding);

  return (
    <>
      <button
        type="button"
        disabled={disabled || !sessionId}
        onClick={onOpen}
        aria-label={t('openLibrary')}
        title={t('openLibrary')}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-stone-500 transition-colors hover:bg-stone-300/45 hover:text-primary-600 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-500 dark:hover:bg-slate-700 dark:hover:text-primary-300"
      >
        <FiFileText size={14} aria-hidden />
      </button>
      {active ? (
        <span
          data-testid="template-binding-chip"
          title={t('boundTemplate', { name: active.templateName })}
          className="flex h-7 max-w-40 shrink-0 items-center gap-1 rounded-lg border border-primary-500/20 bg-primary-500/10 pl-2 pr-1 text-[10px] text-primary-700 dark:border-primary-400/20 dark:bg-primary-500/15 dark:text-primary-200"
        >
          <span className="min-w-0 flex-1 truncate">{active.templateName}</span>
          <button
            type="button"
            aria-label={t('clearBinding')}
            title={t('clearBinding')}
            onClick={() => sessionId && clearBinding(sessionId, null)}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-primary-500/15"
          >
            <FiX size={11} aria-hidden />
          </button>
        </span>
      ) : null}
    </>
  );
};
