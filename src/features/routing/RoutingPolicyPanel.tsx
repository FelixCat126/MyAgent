import React from 'react';
import { FiShield } from 'react-icons/fi';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import type { RoutingPrivacyMode } from './privacyPolicy';

export const RoutingPolicyPanel: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const mode = useModelStore((state) => state.routingPrivacyMode);
  const setMode = useModelStore((state) => state.setRoutingPrivacyMode);
  const gate = useModelStore((state) => state.evaluationMinPassRate);
  const setGate = useModelStore((state) => state.setEvaluationMinPassRate);
  const models = useModelStore((state) => state.models);
  const localCount = models.filter((model) => model.isLocal && model.isChatModel !== false).length;
  return (
    <section className="grid gap-3 rounded-xl border border-stone-200 p-3 dark:border-slate-700 sm:grid-cols-2" data-testid="routing-policy-panel">
      <div>
        <h4 className="flex items-center gap-1.5 text-sm font-medium"><FiShield />{zh ? '隐私与模型路由' : 'Privacy & model routing'}</h4>
        <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '仅本地模式没有可用本地模型时会停止，不会静默使用云端。' : 'Local-only mode stops instead of silently using a cloud model.'}</p>
        <select aria-label={zh ? '路由隐私策略' : 'Routing privacy mode'} className="mt-2 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={mode} onChange={(event) => setMode(event.target.value as RoutingPrivacyMode)}>
          <option value="allow-cloud">{zh ? '允许云端模型' : 'Allow cloud models'}</option>
          <option value="prefer-local">{zh ? '优先本地，必要时可用云端' : 'Prefer local, cloud allowed'}</option>
          <option value="local-only">{zh ? '仅本地模型（禁止云端回退）' : 'Local only (no cloud fallback)'}</option>
        </select>
        <p className={`mt-1 text-[11px] ${mode === 'local-only' && !localCount ? 'text-rose-600' : 'text-stone-500 dark:text-slate-400'}`}>{zh ? `可用本地对话模型：${localCount}` : `Local chat models: ${localCount}`}</p>
      </div>
      <div>
        <h4 className="text-sm font-medium">{zh ? '评测发布门禁' : 'Evaluation publication gate'}</h4>
        <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '最佳候选低于该通过率时，不允许发布为路由建议。' : 'Recommendations below this pass rate cannot be published.'}</p>
        <label className="mt-2 flex items-center gap-2 text-xs"><input aria-label={zh ? '评测最低通过率' : 'Minimum evaluation pass rate'} type="number" min="0" max="100" className="w-24 rounded-lg border border-stone-300 bg-white px-2 py-1.5 dark:border-slate-600 dark:bg-slate-900" value={Math.round(gate * 100)} onChange={(event) => setGate(Math.min(100, Math.max(0, Number(event.target.value) || 0)) / 100)} /><span>%</span></label>
      </div>
    </section>
  );
};
