import React, { useMemo, useState } from 'react';
import { FiCheck, FiTrendingUp } from 'react-icons/fi';
import { useChatStore } from '../../store/chatStore';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import { buildModelRecommendations, type ComparisonTaskKind } from './recommendations';

export const RoutingRecommendations: React.FC = () => {
  const locale = useSettingStore((state) => state.locale);
  const zh = locale !== 'en';
  const sessions = useChatStore((state) => state.sessions);
  const routingRules = useModelStore((state) => state.routingRules);
  const setRoutingRules = useModelStore((state) => state.setRoutingRules);
  const [kind, setKind] = useState<ComparisonTaskKind>('chat');
  const [applied, setApplied] = useState('');
  const runs = useMemo(() => sessions.flatMap((session) => session.comparisons ?? []), [sessions]);
  const recommendations = useMemo(() => buildModelRecommendations(runs, kind), [runs, kind]);

  const apply = (modelId: string, reason: string) => {
    const id = `learned:${kind}`;
    setRoutingRules([{ id, description: reason, enabled: true, match: { kind }, preferModelId: modelId }, ...routingRules.filter((rule) => rule.id !== id)]);
    setApplied(modelId);
  };

  return (
    <section className="rounded-xl border border-stone-200 p-3 dark:border-slate-700" data-testid="routing-recommendations">
      <div className="flex items-center justify-between gap-2"><h4 className="flex items-center gap-1.5 text-sm font-medium"><FiTrendingUp />{zh ? '对比结果反哺路由' : 'Routing recommendations from comparisons'}</h4><select aria-label={zh ? '推荐任务类型' : 'Recommendation task kind'} className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900" value={kind} onChange={(event) => { setKind(event.target.value as ComparisonTaskKind); setApplied(''); }}><option value="chat">{zh ? '普通对话' : 'Chat'}</option><option value="code">{zh ? '代码任务' : 'Code'}</option><option value="summarize">{zh ? '摘要整理' : 'Summarize'}</option></select></div>
      <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">{zh ? '只生成可解释建议；点击应用后才修改路由规则。' : 'Recommendations are explainable and only applied when you click Apply.'}</p>
      {!recommendations.length || !recommendations[0].samples ? <p className="mt-3 text-xs text-stone-400">{zh ? '完成对比并选择人工最佳或 Judge 最佳后，这里会出现建议。' : 'Select a manual or judge best in comparisons to build recommendations.'}</p> : <div className="mt-3 space-y-2">{recommendations.slice(0, 3).map((item) => <div key={item.modelId} className="rounded-lg border border-stone-100 p-2.5 dark:border-slate-800"><div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs font-medium">{item.modelName}</span><span className="text-[11px] text-primary-600">{(item.winRate * 100).toFixed(0)}%</span><button type="button" className="inline-flex items-center gap-1 rounded-lg border border-primary-300 px-2 py-1 text-[11px] text-primary-700 dark:border-primary-700 dark:text-primary-300" onClick={() => apply(item.modelId, item.reason)}>{applied === item.modelId ? <FiCheck /> : null}{applied === item.modelId ? (zh ? '已应用' : 'Applied') : (zh ? '应用推荐' : 'Apply')}</button></div><p className="mt-1 text-[11px] text-stone-500 dark:text-slate-400">{item.reason}</p></div>)}</div>}
    </section>
  );
};
