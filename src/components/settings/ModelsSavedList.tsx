import React from 'react';
import { FiCheck, FiEdit2, FiPlus, FiTrash2, FiType, FiX } from 'react-icons/fi';
import { HUB_BADGE, HUB_CARD, HUB_HINT, HUB_ICON, HUB_INPUT as FORM_INPUT_LG, HUB_LABEL, HUB_SECONDARY } from '../../features/modelHub/styles';
import type { ServiceConnection } from '../../store/connectionStore';
import { confirmDestructive } from '../../store/confirmStore';
import { modelHasUsableImageGenerator } from '../../store/modelStore';
import type { ModelConfig } from '../../types';
import { buildVendorEntries } from '../ModelSelector';

export interface ModelsSavedListProps {
  models: ModelConfig[];
  connections: ServiceConnection[];
  activeModelId: string | null;
  imageGenModelId: string | null;
  embedded: boolean;
  quickRenameId: string | null;
  quickRenameValue: string;
  quickRenameCancelRef: React.MutableRefObject<boolean>;
  label: (zh: string, en: string) => string;
  t: (key: string, vars?: Record<string, string | number>) => string;
  setQuickRenameId: (id: string | null) => void;
  setQuickRenameValue: (value: string) => void;
  startQuickRename: (model: ModelConfig) => void;
  commitQuickRename: (model: ModelConfig) => void;
  setActiveModel: (id: string) => void;
  startEdit: (model: ModelConfig) => void;
  removeModel: (id: string) => void;
  startAdd: () => void;
  setImageGenModel: (id: string | null) => void;
}

export const ModelsSavedList: React.FC<ModelsSavedListProps> = ({
  models,
  connections,
  activeModelId,
  imageGenModelId,
  embedded,
  quickRenameId,
  quickRenameValue,
  quickRenameCancelRef,
  label,
  t,
  setQuickRenameId,
  setQuickRenameValue,
  startQuickRename,
  commitQuickRename,
  setActiveModel,
  startEdit,
  removeModel,
  startAdd,
  setImageGenModel,
}) => {
  const visibleModels = models.filter((model) => model.isChatModel !== false || model.isImageGenerator);
  const imageGenCandidates = models.filter((m) => modelHasUsableImageGenerator(m));

  return (
    <>
      <div className="space-y-2">
        {visibleModels.length === 0 ? (
          <div className={`${HUB_CARD} py-7 text-center text-xs text-stone-500 dark:text-slate-400`}>
            {t('settings.list.empty')}
          </div>
        ) : (
          visibleModels.map((model) => (
            <div
              key={model.id}
              className={`${HUB_CARD} flex flex-wrap items-start gap-2`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {quickRenameId === model.id ? (
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      <input
                        autoFocus
                        aria-label={`${label('快速重命名', 'Quick rename')} ${model.name}`}
                        className="h-7 min-w-0 flex-1 rounded-md border border-primary-400 bg-white px-2 text-xs text-stone-800 outline-none focus:ring-2 focus:ring-primary-500/30 dark:bg-slate-950 dark:text-slate-100"
                        value={quickRenameValue}
                        onChange={(event) => setQuickRenameValue(event.target.value)}
                        onBlur={() => commitQuickRename(model)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            commitQuickRename(model);
                          } else if (event.key === 'Escape') {
                            event.preventDefault();
                            quickRenameCancelRef.current = true;
                            setQuickRenameId(null);
                          }
                        }}
                      />
                      <button type="button" className={`${HUB_ICON} !h-7 !w-7 text-emerald-600`} title={label('保存名称', 'Save name')} aria-label={label('保存名称', 'Save name')} onMouseDown={(event) => event.preventDefault()} onClick={() => commitQuickRename(model)}><FiCheck size={12} /></button>
                      <button type="button" className={`${HUB_ICON} !h-7 !w-7`} title={label('取消重命名', 'Cancel rename')} aria-label={label('取消重命名', 'Cancel rename')} onMouseDown={(event) => event.preventDefault()} onClick={() => { quickRenameCancelRef.current = true; setQuickRenameId(null); }}><FiX size={12} /></button>
                    </div>
                  ) : (
                    <>
                      <button type="button" className="max-w-full truncate rounded px-0.5 text-left text-xs font-semibold text-stone-800 hover:text-primary-700 dark:text-white dark:hover:text-primary-300" title={label('点击名称快速重命名', 'Click name to rename')} onClick={() => startQuickRename(model)}>
                        {model.name}
                      </button>
                      <button type="button" className={`${HUB_ICON} !h-6 !w-6 shrink-0`} title={label('快速重命名', 'Quick rename')} aria-label={label('快速重命名', 'Quick rename')} onClick={() => startQuickRename(model)}><FiType size={11} /></button>
                    </>
                  )}
                  {model.isChatModel !== false && <span className={HUB_BADGE}>{label('对话', 'Chat')}</span>}
                  {model.id === activeModelId && <span className="rounded-md bg-primary-500/10 px-1.5 py-0.5 text-[10px] text-primary-700 dark:text-primary-300">{label('当前', 'Current')}</span>}
                  {model.isImageGenerator && (
                    <span className={HUB_BADGE}>
                      {t('settings.badge.imageGen')}
                    </span>
                  )}
                  {model.isVideoGenerator && (
                    <span className={HUB_BADGE}>
                      {t('settings.badge.video')}
                    </span>
                  )}
                  {model.isLocal && (
                    <span className={HUB_BADGE}>
                      {t('settings.badge.local')}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-[10px] text-stone-500 dark:text-slate-500">
                  {model.isChatModel === false ? model.imageGeneratorConfig?.model || model.imageGeneratorConfig?.command : model.modelName}
                </div>
              </div>

              {embedded && model.isChatModel !== false && model.id !== activeModelId && <button className={`${HUB_SECONDARY} !min-h-8 !px-2 !py-1 text-[10px]`} onClick={() => setActiveModel(model.id)}>{label('使用', 'Use')}</button>}
              <button
                type="button"
                onClick={() => startEdit(model)}
                className={HUB_ICON}
                title={t('settings.list.edit')}
              >
                <FiEdit2 size={13} />
              </button>

              <button
                type="button"
                onClick={() => {
                  void confirmDestructive(
                    t('settings.list.confirmDelete', { name: model.name })
                  ).then((ok) => {
                    if (ok) removeModel(model.id);
                  });
                }}
                className={`${HUB_ICON} hover:!text-rose-600`}
                title={t('settings.list.delete')}
              >
                <FiTrash2 size={13} />
              </button>
            </div>
          ))
        )}
      </div>
      {!embedded && <div className="border-t border-stone-300/38 px-3 pb-3 pt-2.5 dark:border-white/10">
        <button
          type="button"
          onClick={startAdd}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-primary-700"
        >
          <FiPlus size={16} />
          {t('settings.list.add')}
        </button>
      </div>}
      {imageGenCandidates.length > 0 && (
        <div data-testid="image-model-selection" className="min-w-0 px-3 pb-4 pt-4">
          <div data-testid="image-model-selection-content" className="min-w-0 space-y-2 border-t border-stone-300/38 pt-4 dark:border-white/10">
            <label className={`${HUB_LABEL} break-words`}>
              {t('settings.imageGenModel')}
            </label>
            <select
              aria-label={t('settings.imageGenModel')}
              value={imageGenModelId ?? ''}
              onChange={(e) => setImageGenModel(e.target.value || null)}
              className={FORM_INPUT_LG}
            >
              <option value="">{t('settings.imageGenModelAuto')}</option>
              {buildVendorEntries(imageGenCandidates, connections, (k) => t(k)).map((v) => (
                <optgroup key={v.key} label={v.label}>
                  {v.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}{m.modelName ? `（${m.modelName}）` : ''}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <p className={`${HUB_HINT} break-words`}>
              {t('settings.imageGenModelHint')}
            </p>
          </div>
        </div>
      )}
    </>
  );
};
