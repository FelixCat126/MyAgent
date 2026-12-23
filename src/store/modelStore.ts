import { resolveModelConnection } from './connectionStore';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ModelConfig, type ChatApiMode } from '../types';
import { resolveChatApiMode } from '../utils/chatApiMode';
import { PERSIST_KEYS } from '../utils/persistKeys';
import { zustandPersistJson } from '../utils/zustandFileStorage';
import { normalizeRoutingPrivacyMode } from '../features/routing/privacyPolicy';

/**
 * 判断一个模型是否配置了可用的生图工具（HTTP endpoint 或 CLI command）。
 * 独立于对话模型：对话模型和生图模型可以是不同的 ModelConfig。
 */
export function modelHasUsableImageGenerator(m: ModelConfig | undefined | null): boolean {
  if (!m?.isImageGenerator || !m.imageGeneratorConfig) return false;
  const c = m.imageGeneratorConfig;
  if (c.type === 'http') return Boolean(String(c.endpoint ?? '').trim());
  return Boolean(String(c.command ?? '').trim());
}

/** 为旧配置推断并落盘显式接口模式（openai | anthropic） */
export function suggestPersistedChatApiMode(
  m: Pick<ModelConfig, 'provider' | 'apiUrl' | 'modelName' | 'chatApiMode'>
): Exclude<ChatApiMode, 'auto'> {
  return resolveChatApiMode({ ...m, chatApiMode: 'auto' });
}

function withSuggestedChatApiMode(m: ModelConfig): ModelConfig {
  return { ...m, chatApiMode: m.chatApiMode ?? 'auto' };
}

interface ModelStore {
  models: ModelConfig[];
  connectionMigrationVersion: number;
  pendingConnectionMigrationIds: string[];
  activeModelId: string | null;
  /** 独立生图模型 ID；null = 自动选择第一个可用的生图模型（向后兼容） */
  imageGenModelId: string | null;
  /** 默认本机模型是否已注入过（true 后用户删光不再自动回填） */
  defaultModelsSeeded: boolean;
  /**
   * 路由规则（v3 持久化）：按数组顺序求值，首条命中即生效；落选回 activeModelId。
   * 内置三条：长上下文走便宜模型、含代码走代码模型、含图片走 vision 模型。
   * 用户可在 settings 编辑（v1 不做 UI，先用 defaultModels 占位）。
   */
  routingRules: import('../agent/modelRouting').RoutingRule[];
  routingPrivacyMode: import('../features/routing/privacyPolicy').RoutingPrivacyMode;
  evaluationMinPassRate: number;

  // Actions
  addModel: (config: ModelConfig) => void;
  removeModel: (id: string) => void;
  updateModel: (id: string, config: Partial<ModelConfig>) => void;
  setActiveModel: (id: string) => void;
  setImageGenModel: (id: string | null) => void;
  getActiveModel: () => ModelConfig | null;
  initializeDefaultModels: () => void;
  /** 生效的生图模型：优先 imageGenModelId，否则自动找第一个可用生图模型 */
  getEffectiveImageGenModel: () => ModelConfig | undefined;
  /** 设置路由规则（v1 仅支持整组覆盖；UI 接入后再加 add/remove/toggle） */
  setRoutingRules: (rules: import('../agent/modelRouting').RoutingRule[]) => void;
  setRoutingPrivacyMode: (mode: import('../features/routing/privacyPolicy').RoutingPrivacyMode) => void;
  setEvaluationMinPassRate: (value: number) => void;
}

// 默认 Ollama 模型配置
const defaultOllamaModels: ModelConfig[] = [
  {
    id: 'ollama-qwen3-vl-8b',
    name: 'Qwen3-VL 8B (本地)',
    provider: 'ollama',
    apiUrl: 'http://127.0.0.1:11434',
    apiKey: '',
    modelName: 'qwen3-vl:8b',
    chatApiMode: 'openai',
    isLocal: true,
    maxTokens: 16384,
  },
  {
    id: 'ollama-qwen3-vl-2b',
    name: 'Qwen3-VL 2B (本地)',
    provider: 'ollama',
    apiUrl: 'http://127.0.0.1:11434',
    apiKey: '',
    modelName: 'qwen3-vl:2b',
    chatApiMode: 'openai',
    isLocal: true,
    maxTokens: 16384,
  },
  {
    id: 'ollama-gemma4-26b',
    name: 'Gemma4 26B (本地)',
    provider: 'ollama',
    apiUrl: 'http://127.0.0.1:11434',
    apiKey: '',
    modelName: 'gemma4:26b',
    chatApiMode: 'openai',
    isLocal: true,
    maxTokens: 16384,
  },
];

export const useModelStore = create<ModelStore>()(
  persist(
    (set, get) => ({
      models: [],
      connectionMigrationVersion: 0,
      pendingConnectionMigrationIds: [],
      activeModelId: null,
      imageGenModelId: null,
      defaultModelsSeeded: false,
      routingRules: [],
      routingPrivacyMode: 'allow-cloud',
      evaluationMinPassRate: 0,

      initializeDefaultModels: () => {
        const { models } = get();
        /** 仅首次启动（从未注入过）补默认本机候选；用户主动删光后保持空列表，
         *  不再自动回填——避免「删除的选项反复自动出现」 */
        if (models.length > 0) return;
        if (get().defaultModelsSeeded) return;

        set({
          models: defaultOllamaModels,
          activeModelId: defaultOllamaModels[0]?.id || null,
          defaultModelsSeeded: true,
        });
      },

      addModel: (config: ModelConfig) => {
        set((state: ModelStore) => ({
          models: [...state.models, withSuggestedChatApiMode(config)],
          activeModelId: state.activeModelId || (config.isChatModel !== false ? config.id : null),
        }));
      },

      removeModel: (id: string) => {
        set((state: ModelStore) => {
          const newModels = state.models.filter((m: ModelConfig) => m.id !== id);
          return {
            models: newModels,
            pendingConnectionMigrationIds: state.pendingConnectionMigrationIds.filter(value => value !== id),
            activeModelId: state.activeModelId === id
              ? (newModels.find(m => m.isChatModel !== false)?.id ?? null)
              : state.activeModelId,
            /** 删除的恰好是生图模型 → 清空，回退到自动选择 */
            imageGenModelId: state.imageGenModelId === id ? null : state.imageGenModelId,
          };
        });
      },

      updateModel: (id: string, config: Partial<ModelConfig>) => {
        set((state: ModelStore) => {
          const models = state.models.map(m => m.id === id ? withSuggestedChatApiMode({ ...m, ...config }) : m);
          const active = models.find(m => m.id === state.activeModelId && m.isChatModel !== false) ?? models.find(m => m.isChatModel !== false);
          const independentlyEdited = ['connectionId','provider','apiUrl','apiKey','chatApiMode','isLocal','isChatModel','imageGeneratorConfig','videoGeneratorConfig'].some(key => Object.prototype.hasOwnProperty.call(config,key));
          return { models, activeModelId: active?.id ?? null, ...(independentlyEdited ? {pendingConnectionMigrationIds:state.pendingConnectionMigrationIds.filter(value=>value!==id)} : {}) };
        });
      },

      setActiveModel: (id: string) => {
        /** 校验 id 存在避免 setState 一个不存在的 activeModelId（getActiveModel 会返 null） */
        if (!get().models.some((m) => m.id === id && m.isChatModel !== false)) return;
        set({ activeModelId: id });
      },

      setImageGenModel: (id: string | null) => {
        set({ imageGenModelId: id });
      },

      getActiveModel: () => {
        const { models, activeModelId } = get();
        const model = models.find((m: ModelConfig) => m.id === activeModelId && m.isChatModel !== false) || models.find(m => m.isChatModel !== false);
        return model ? resolveModelConnection(model) : null;
      },

      getEffectiveImageGenModel: () => {
        const { models, imageGenModelId } = get();
        /** 1) 显式选定的生图模型 */
        if (imageGenModelId) {
          const m = models.find((x) => x.id === imageGenModelId);
          if (m && modelHasUsableImageGenerator(m)) return resolveModelConnection(m);
        }
        /** 2) 自动选择第一个配置了可用生图工具的模型 */
        const model = models.find((m) => modelHasUsableImageGenerator(m));
        return model ? resolveModelConnection(model) : undefined;
      },

      setRoutingRules: (rules) => set({ routingRules: rules }),
      setRoutingPrivacyMode: (routingPrivacyMode) => set({ routingPrivacyMode }),
      setEvaluationMinPassRate: (value) => set({ evaluationMinPassRate: Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0 }),
    }),
    {
      name: PERSIST_KEYS.model,
      storage: zustandPersistJson,
      version: 4,
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<ModelStore>;
        return {...current,...saved,connectionMigrationVersion:saved.connectionMigrationVersion ?? 0,pendingConnectionMigrationIds:Array.isArray(saved.pendingConnectionMigrationIds)?saved.pendingConnectionMigrationIds:[],routingPrivacyMode:normalizeRoutingPrivacyMode(saved.routingPrivacyMode),evaluationMinPassRate:typeof saved.evaluationMinPassRate==='number'&&Number.isFinite(saved.evaluationMinPassRate)?Math.min(1,Math.max(0,saved.evaluationMinPassRate)):0};
      },
      migrate: (persistedState, fromVersion) => {
        const state = persistedState as {
          models?: ModelConfig[];
          activeModelId?: string | null;
          imageGenModelId?: string | null;
        };
        if (!state || !Array.isArray(state.models)) return persistedState as typeof state;
        if (fromVersion < 1) {
          state.models = state.models.map((m) => withSuggestedChatApiMode(m));
        }
        /** v2 → v3: 路由规则上线；老数据 routingRules=[]，由调用方在首次请求时按 BUILTIN_ROUTING_RULES 兜底 */
        if (fromVersion < 3) {
          (state as { routingRules?: unknown }).routingRules = [];
        }
        if (fromVersion < 4) {
          (state as { routingPrivacyMode?: unknown }).routingPrivacyMode = 'allow-cloud';
          (state as { evaluationMinPassRate?: unknown }).evaluationMinPassRate = 0;
        }
        return state;
      },
      onRehydrateStorage: () => (state) => {
        if (!state?.models?.length) return;
        const models = state.models.map((m) => withSuggestedChatApiMode(m));
        const changed = models.some((m, i) => m.chatApiMode !== state.models[i]?.chatApiMode);
        if (changed) {
          useModelStore.setState({ models });
        }
      },
    }
  )
);
