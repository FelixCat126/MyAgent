import React, { useEffect, useMemo, useState } from 'react';
import { useModelStore } from '../../store/modelStore';
import { privacyCandidates } from '../routing/privacyPolicy';
import { HybridSemanticReviewPanel } from './HybridSemanticReviewPanel';
import { useSemanticReviewInputStore } from './inputStore';

export const SemanticReviewWorkspace: React.FC = () => {
  const input = useSemanticReviewInputStore((state) => state.input);
  const setInput = useSemanticReviewInputStore((state) => state.setInput);
  useEffect(() => {
    const listener = (event: Event) => {
      const detail = (event as CustomEvent<typeof input>).detail;
      if (detail?.diff && detail.left && detail.right) setInput(detail);
    };
    window.addEventListener('myagent-semantic-input', listener);
    return () => window.removeEventListener('myagent-semantic-input', listener);
  }, [setInput]);
  const models = useModelStore((state) => state.models);
  const privacyMode = useModelStore((state) => state.routingPrivacyMode);
  const [modelId, setModelId] = useState('');
  const candidates = useMemo(() => privacyCandidates(models.filter((model) => model.isChatModel !== false), privacyMode), [models, privacyMode]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 p-3 dark:border-slate-700"><span className="text-xs text-stone-500 dark:text-slate-400">可选模型复核（不调用模型则仅确定性检查）</span><select aria-label="语义复核模型" className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900" value={modelId} onChange={(event) => setModelId(event.target.value)}><option value="">不使用模型</option>{candidates.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}</select></div>
      {input ? <HybridSemanticReviewPanel input={input} model={candidates.find((model) => model.id === modelId)} /> : <p className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-xs text-stone-500 dark:border-slate-700 dark:text-slate-400">请先在“文档差异”中运行一次比较，原文和结构化结果会出现在这里。</p>}
    </div>
  );
};
