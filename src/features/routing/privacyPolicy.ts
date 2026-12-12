import type { ModelConfig } from '../../types/model';

export type RoutingPrivacyMode = 'allow-cloud' | 'prefer-local' | 'local-only';

export function normalizeRoutingPrivacyMode(value: unknown): RoutingPrivacyMode {
  return value === 'prefer-local' || value === 'local-only' ? value : 'allow-cloud';
}

export function privacyCandidates(models: readonly ModelConfig[], mode: RoutingPrivacyMode): ModelConfig[] {
  if (mode === 'allow-cloud') return [...models];
  const local = models.filter((model) => model.isLocal);
  return mode === 'local-only' ? local : [...local, ...models.filter((model) => !model.isLocal)];
}

export function localOnlyModelError(): Error {
  return new Error('当前为“仅本地模型”隐私模式，但没有可用的本地对话模型；请配置本地模型或调整隐私策略，未切换到云端。');
}

export function assertModelAllowedByPrivacy(model: ModelConfig, mode: RoutingPrivacyMode): void {
  if (mode === 'local-only' && !model.isLocal) throw localOnlyModelError();
}
