import { resolveModelConnection, hasCurrentCapability } from '../store/connectionStore';
import { useSettingStore } from '../store/settingStore';
import { localOnlyModelError, privacyCandidates, type RoutingPrivacyMode } from '../features/routing/privacyPolicy';
/**
 * 发送前按路由规则挑选模型；未命中则按混合算力策略或回退 activeModel。
 */

import type { Message, ModelConfig } from '../types';
import {
  BUILTIN_ROUTING_RULES,
  detectContainsCode,
  pickHybridModelId,
  pickModelId,
  type RouteContext,
  type RouteKind,
  type RoutingRule,
} from './modelRouting';

export function resolveFallbackModels(opts: {
  models: ModelConfig[];
  activeModel: ModelConfig;
  hasImages: boolean;
  privacyMode?: RoutingPrivacyMode;
}): ModelConfig[] {
  const seen = new Set<string>([opts.activeModel.id]);
  const resolved: ModelConfig[] = [];
  const candidates = privacyCandidates(opts.models, opts.privacyMode ?? 'allow-cloud');
  for (const id of opts.activeModel.fallbackModelIds ?? []) {
    if (seen.has(id)) continue;
    const model = candidates.find((item) => item.id === id && item.isChatModel !== false);
    if (!model || hasCurrentCapability(model, 'chat') === false) continue;
    if (opts.hasImages && hasCurrentCapability(model, 'vision') === false) continue;
    seen.add(id);
    resolved.push(resolveModelConnection(model));
  }
  return resolved;
}

export function resolveSendModel(opts: {
  models: ModelConfig[];
  activeModel: ModelConfig;
  routingRules: RoutingRule[];
  history: Message[];
  userText: string;
  hasImages: boolean;
  privacyMode?: RoutingPrivacyMode;
  kind?: RouteKind;
  rolePackId?: string;
}): ModelConfig {
  const rules = opts.routingRules.length > 0 ? opts.routingRules : BUILTIN_ROUTING_RULES;
  const msgs = [
    ...opts.history.map((m) => ({ role: m.role, content: m.content ?? '' })),
    { role: 'user' as const, content: opts.userText },
  ];
  const totalLen = msgs.reduce((s, m) => s + m.content.length, 0);
  const containsCode = detectContainsCode(msgs);
  const kind: RouteKind = opts.kind ?? (containsCode ? 'code' : 'chat');
  const ctx: RouteContext = {
    kind,
    messagesLen: msgs.length,
    hasImages: opts.hasImages,
    containsCode,
    averageMessageLen: msgs.length ? totalLen / msgs.length : 0,
    lastRole: 'user',
  };
  const available=opts.models.filter(model=>hasCurrentCapability(model,'chat')!==false&&(!opts.hasImages||hasCurrentCapability(model,'vision')!==false));
  const privacyMode = opts.privacyMode ?? 'allow-cloud';
  const candidates = privacyCandidates(available, privacyMode);
  const local = candidates.filter((model) => model.isLocal);
  if (privacyMode === 'local-only' && !local.length) throw localOnlyModelError();
  const preferLocal = privacyMode !== 'allow-cloud' && local.length > 0;
  const selectionPool = preferLocal ? local : candidates;
  const picked = pickModelId(rules, ctx, selectionPool);
  if (picked) return resolveModelConnection(opts.models.find((m) => m.id === picked) ?? opts.activeModel);
  if (useSettingStore.getState().hybridAutoRoutingEnabled) {
    const hybrid = pickHybridModelId({
      ctx,
      models: selectionPool,
      activeModelId: opts.activeModel.id,
      rolePackId: opts.rolePackId,
    });
    if (hybrid) {
      const hybridModel = selectionPool.find((m) => m.id === hybrid.modelId);
      if (hybridModel) return resolveModelConnection(hybridModel);
    }
  }
  const fallback = preferLocal && !opts.activeModel.isLocal ? local[0] : opts.activeModel;
  return resolveModelConnection(fallback);
}
