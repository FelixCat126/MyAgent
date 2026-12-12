import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FiChevronLeft, FiSearch, FiSettings } from 'react-icons/fi';
import { useModelStore } from '../store/modelStore';
import { useConnectionStore, type ServiceConnection } from '../store/connectionStore';
import { ModelConfig } from '../types';
import { useI18n } from '../hooks/useI18n';
import { inferChatVendorGroup } from '../utils/chatVendorGroup';

export interface ModelSelectorProps {
  /** 嵌入输入条右侧的极简样式 */
  compact?: boolean;
  className?: string;
  /** 无模型时的引导：点击直接打开设置（未传则退化为全局事件） */
  onOpenSettings?: () => void;
}

/** 厂家聚合视图的一行 */
interface VendorEntry {
  key: string;
  label: string;
  /** 排序权重：本地/其他靠尾 */
  order: number;
  models: ModelConfig[];
}

/**
 * 厂家聚合：优先用模型挂靠的服务连接（= 用户配置的厂家）；
 * 未挂靠的独立模型退回 URL/厂商推断；再不行归「其他服务」。
 */
export function buildVendorEntries(
  models: ModelConfig[],
  connections: readonly ServiceConnection[],
  fallbackLabel: (key: 'modelSelect.localGroup' | 'modelSelect.otherGroup') => string
): VendorEntry[] {
  const map = new Map<string, VendorEntry>();
  for (const m of models) {
    let label: string;
    let order = 500;
    if (m.connectionId) {
      const c = connections.find((x) => x.id === m.connectionId);
      label = c?.name?.trim() || fallbackLabel('modelSelect.otherGroup');
      order = c ? 100 : 900;
      if (c?.isLocal || c?.provider === 'ollama') order = 800;
    } else {
      const g = inferChatVendorGroup(m);
      label = g.labelKey ? fallbackLabel(g.labelKey) : g.label;
      order = g.order >= 800 ? 800 : g.order;
    }
    const key = label;
    let entry = map.get(key);
    if (!entry) {
      entry = { key, label, order, models: [] };
      map.set(key, entry);
    }
    entry.models.push(m);
  }
  return [...map.values()].sort(
    (a, b) => a.order - b.order || a.label.localeCompare(b.label)
  );
}

const ModelSelector: React.FC<ModelSelectorProps> = ({ compact, className, onOpenSettings }) => {
  const { t } = useI18n();
  const { models, activeModelId, setActiveModel, getActiveModel } = useModelStore();
  const connections = useConnectionStore((s) => s.connections);
  const chatModels = useMemo(() => models.filter((m) => m.isChatModel !== false), [models]);
  const activeModel = getActiveModel();

  const [open, setOpen] = useState(false);
  const [drillVendor, setDrillVendor] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);

  const vendors = useMemo(
    () => buildVendorEntries(chatModels, connections, (k) => t(k)),
    [chatModels, connections, t]
  );

  /** 触发器显示：厂家 · 模型（找不到厂家只显示模型名） */
  const activeVendorLabel = useMemo(() => {
    if (!activeModel) return '';
    const entry = vendors.find((v) => v.models.some((m) => m.id === activeModel.id));
    return entry?.label ?? '';
  }, [activeModel, vendors]);
  const triggerLabel = activeModel
    ? activeVendorLabel && activeVendorLabel !== activeModel.name
      ? `${activeVendorLabel} · ${activeModel.name}`
      : activeModel.name
    : t('modelSelect.placeholder');

  /** Esc 关闭 / 外点关闭 */
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
      /** C3: 数字键 1-9 快捷——一级视图进厂家，二级视图选模型 */
      const n = parseInt(e.key, 10);
      if (!Number.isFinite(n) || n < 1 || n > 9) return;
      if (searching) return;
      if (!drillVendor) {
        const v = vendors[n - 1];
        if (v) {
          e.preventDefault();
          setDrillVendor(v.key);
        }
      } else {
        const v = vendors.find((x) => x.key === drillVendor);
        const m = v?.models[n - 1];
        if (m) {
          e.preventDefault();
          pick(m.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const pick = (id: string) => {
    setActiveModel(id);
    setOpen(false);
    setDrillVendor(null);
    setQuery('');
  };

  const q = query.trim().toLowerCase();
  const searching = q.length > 0;
  /** 搜索时：跨厂家过滤（模型名/厂家名命中） */
  const filteredVendors = searching
    ? vendors
        .map((v) => ({
          ...v,
          models: v.models.filter(
            (m) =>
              m.name.toLowerCase().includes(q) ||
              m.modelName.toLowerCase().includes(q) ||
              v.label.toLowerCase().includes(q)
          ),
        }))
        .filter((v) => v.models.length > 0)
    : vendors;

  const triggerCls = compact
    ? 'h-7 max-w-[10.5rem] cursor-pointer truncate rounded-md border border-stone-400/40 bg-stone-200/80 px-2 text-[10px] font-medium leading-none text-stone-700 transition-colors hover:bg-stone-300/80 focus:outline-none focus:ring-1 focus:ring-primary-500/40 dark:border-slate-600 dark:bg-slate-900/80 dark:text-slate-200 dark:hover:bg-slate-800'
    : 'w-full min-w-0 max-w-full cursor-pointer truncate rounded-lg border border-stone-400/35 bg-stone-100/90 px-3 py-2 text-left text-xs font-medium text-stone-800 transition-colors hover:bg-stone-200/90 focus:outline-none focus:ring-2 focus:ring-primary-500/40 dark:border-slate-600 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700/90';

  if (chatModels.length === 0) {
    const emptyCls = compact
      ? 'h-7 cursor-pointer rounded-md border border-dashed border-stone-400/40 bg-stone-200/80 px-2 text-[10px] font-medium text-stone-600 transition-colors hover:bg-stone-300/80 focus:outline-none dark:border-slate-600 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:bg-slate-800'
      : 'w-full cursor-pointer rounded-lg border border-dashed border-stone-400/40 bg-stone-100/90 px-3 py-2 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-200/90 focus:outline-none dark:border-slate-600 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700/90';
    return (
      <div className={`flex min-w-0 items-center ${compact ? 'shrink-0 justify-end' : 'w-full'} ${className ?? ''}`}>
        <button
          type="button"
          className={emptyCls}
          onClick={() => (onOpenSettings ? onOpenSettings() : window.dispatchEvent(new CustomEvent('myagent-open-settings')))}
          title={t('modelSelect.emptyAction')}
        >
          {t('modelSelect.emptyAction')}
        </button>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={`relative flex min-w-0 items-center ${compact ? 'shrink-0 justify-end' : 'w-full'} ${className ?? ''}`}
    >
      <button
        type="button"
        className={triggerCls}
        onClick={() => setOpen((v) => !v)}
        title={triggerLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="block truncate">{triggerLabel}</span>
      </button>

      {open && (
        <>
          {/* 外点关闭层 */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            role="listbox"
            className="absolute bottom-full right-0 z-50 mb-1.5 flex max-h-[min(24rem,60vh)] w-[min(20rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-stone-300/70 bg-white shadow-xl dark:border-slate-600/70 dark:bg-slate-900"
          >
            {/* 搜索框 */}
            <div className="flex shrink-0 items-center gap-1.5 border-b border-stone-200 px-2.5 py-2 dark:border-slate-700">
              {drillVendor && !searching ? (
                <button
                  type="button"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-stone-500 hover:bg-stone-100 dark:text-slate-400 dark:hover:bg-slate-800"
                  onClick={() => setDrillVendor(null)}
                  aria-label={t('modelSelect.backToVendors')}
                >
                  <FiChevronLeft size={13} />
                </button>
              ) : (
                <FiSearch size={12} className="shrink-0 text-stone-400 dark:text-slate-500" aria-hidden />
              )}
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('modelSelect.searchPh')}
                className="min-w-0 flex-1 bg-transparent text-xs text-stone-800 placeholder-stone-400 focus:outline-none dark:text-slate-100 dark:placeholder-slate-500"
              />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {searching ? (
                /* 搜索结果：按厂家分段平铺 */
                filteredVendors.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-stone-500 dark:text-slate-500">
                    {t('modelSelect.noMatch')}
                  </p>
                ) : (
                  filteredVendors.map((v) => (
                    <div key={`s-${v.key}`}>
                      <p className="sticky top-0 bg-stone-50 px-2.5 py-1 text-[10px] font-semibold text-stone-500 dark:bg-slate-800/90 dark:text-slate-400">
                        {v.label}
                      </p>
                      {v.models.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          role="option"
                          aria-selected={m.id === activeModelId}
                          onClick={() => pick(m.id)}
                          className={`flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs transition-colors ${
                            m.id === activeModelId
                              ? 'bg-primary-500/10 font-medium text-primary-700 dark:text-primary-300'
                              : 'text-stone-700 hover:bg-stone-100 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className="min-w-0 truncate">{m.name}</span>
                          {m.id === activeModelId && (
                            <span className="shrink-0 text-[9px] text-primary-600 dark:text-primary-400">
                              {t('modelSelect.currentTag')}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  ))
                )
              ) : !drillVendor ? (
                /* 一级：厂家列表（聚焦——先选厂家） */
                vendors.map((v, idx) => {
                  const activeInside = v.models.some((m) => m.id === activeModelId);
                  return (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => setDrillVendor(v.key)}
                      className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs transition-colors ${
                        activeInside
                          ? 'bg-primary-500/5 text-primary-700 dark:text-primary-300'
                          : 'text-stone-700 hover:bg-stone-100 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="min-w-0 truncate font-medium">{v.label}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        <kbd className="rounded border border-stone-300 px-1 text-[8px] text-stone-400 dark:border-slate-600 dark:text-slate-500">{idx + 1}</kbd>
                        <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[9px] text-stone-500 dark:bg-slate-800 dark:text-slate-400">
                          {v.models.length}
                        </span>
                      </span>
                    </button>
                  );
                })
              ) : (
                /* 二级：该厂家的模型 */
                (vendors.find((v) => v.key === drillVendor)?.models ?? []).map((m, idx) => (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    aria-selected={m.id === activeModelId}
                    onClick={() => pick(m.id)}
                    className={`flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs transition-colors ${
                      m.id === activeModelId
                        ? 'bg-primary-500/10 font-medium text-primary-700 dark:text-primary-300'
                        : 'text-stone-700 hover:bg-stone-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="min-w-0 truncate">
                      {m.name}
                      {m.modelName && m.modelName !== m.name ? (
                        <span className="ml-1.5 text-[10px] text-stone-400 dark:text-slate-500">{m.modelName}</span>
                      ) : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {m.id === activeModelId && (
                        <span className="text-[9px] text-primary-600 dark:text-primary-400">
                          {t('modelSelect.currentTag')}
                        </span>
                      )}
                      <kbd className="rounded border border-stone-300 px-1 text-[8px] text-stone-400 dark:border-slate-600 dark:text-slate-500">{idx + 1}</kbd>
                    </span>
                  </button>
                ))
              )}
            </div>

            {/* 底部：管理入口 */}
            <div className="shrink-0 border-t border-stone-200 px-2.5 py-1.5 dark:border-slate-700">
              <button
                type="button"
                className="flex items-center gap-1.5 text-[10px] text-stone-500 transition-colors hover:text-primary-600 dark:text-slate-400 dark:hover:text-primary-400"
                onClick={() => {
                  setOpen(false);
                  onOpenSettings ? onOpenSettings() : window.dispatchEvent(new CustomEvent('myagent-open-settings'));
                }}
              >
                <FiSettings size={11} aria-hidden />
                {t('modelSelect.manage')}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default ModelSelector;
