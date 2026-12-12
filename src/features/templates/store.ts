import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import { searchPromptTemplates } from './search';
import {
  createPromptTemplate,
  normalizePromptTemplate,
  normalizePromptTemplateBinding,
  normalizePromptTemplates,
} from './template';
import type {
  CreatePromptTemplateInput,
  PromptTemplate,
  UpdatePromptTemplateInput,
} from './types';

export const PROMPT_TEMPLATE_STORAGE_KEY = 'prompt-template-storage' as const;
export const PROMPT_TEMPLATE_STORE_VERSION = 1;

interface PersistedPromptTemplateState {
  templates: PromptTemplate[];
  builtinSeeded: boolean;
}

export interface PromptTemplateStore {
  templates: PromptTemplate[];
  builtinSeeded: boolean;
  createTemplate: (input: CreatePromptTemplateInput) => PromptTemplate;
  getTemplate: (id: string) => PromptTemplate | undefined;
  updateTemplate: (
    id: string,
    input: UpdatePromptTemplateInput,
  ) => PromptTemplate | undefined;
  deleteTemplate: (id: string) => boolean;
  setFavorite: (id: string, favorite: boolean) => PromptTemplate | undefined;
  toggleFavorite: (id: string) => PromptTemplate | undefined;
  searchTemplates: (query: string) => PromptTemplate[];
  ensureBuiltinTemplates: (inputs: CreatePromptTemplateInput[]) => void;
}

function persistedTemplates(value: unknown): unknown {
  if (Array.isArray(value)) return value;
  if (value !== null && typeof value === 'object') {
    return (value as { templates?: unknown }).templates;
  }
  return undefined;
}

export const usePromptTemplateStore = create<PromptTemplateStore>()(
  persist(
    (set, get) => ({
      templates: [],
      builtinSeeded: false,

      ensureBuiltinTemplates: (inputs) => {
        if (get().builtinSeeded) return;
        const existing = new Set(get().templates.map((template) => template.id));
        const additions = inputs.filter((input) => input.id && !existing.has(input.id)).map((input) => createPromptTemplate(input));
        set((state) => ({ templates: [...state.templates, ...additions], builtinSeeded: true }));
      },

      createTemplate: (input) => {
        const template = createPromptTemplate(input);
        if (get().templates.some((item) => item.id === template.id)) {
          throw new Error(`模板 id 已存在：${template.id}`);
        }
        set((state) => ({ templates: [...state.templates, template] }));
        return template;
      },

      getTemplate: (id) => get().templates.find((template) => template.id === id),

      updateTemplate: (id, input) => {
        const current = get().templates.find((template) => template.id === id);
        if (!current) return undefined;
        const body = input.body === undefined ? current.body : input.body;
        const updated = normalizePromptTemplate({
          id: current.id,
          name: input.name === undefined ? current.name : input.name,
          body,
          tags: input.tags === undefined ? current.tags : input.tags,
          favorite: input.favorite === undefined ? current.favorite : input.favorite,
          variables: input.variables === undefined ? current.variables : input.variables,
          binding:
            input.binding === undefined
              ? current.binding
              : normalizePromptTemplateBinding({ ...current.binding, ...input.binding }),
          steps: input.steps === undefined ? current.steps : input.steps,
          createdAt: current.createdAt,
          updatedAt: Date.now(),
        })!;
        set((state) => ({
          templates: state.templates.map((template) =>
            template.id === id ? updated : template,
          ),
        }));
        return updated;
      },

      deleteTemplate: (id) => {
        const exists = get().templates.some((template) => template.id === id);
        if (!exists) return false;
        set((state) => ({
          templates: state.templates.filter((template) => template.id !== id),
        }));
        return true;
      },

      setFavorite: (id, favorite) => get().updateTemplate(id, { favorite }),

      toggleFavorite: (id) => {
        const current = get().getTemplate(id);
        return current ? get().updateTemplate(id, { favorite: !current.favorite }) : undefined;
      },

      searchTemplates: (query) => searchPromptTemplates(get().templates, query),
    }),
    {
      name: PROMPT_TEMPLATE_STORAGE_KEY,
      version: PROMPT_TEMPLATE_STORE_VERSION,
      storage: zustandPersistJson,
      partialize: (state): PersistedPromptTemplateState => ({ templates: state.templates, builtinSeeded: state.builtinSeeded }),
      /** 无版本旧数据和当前版本缺字段数据都走同一套缺省归一化。 */
      migrate: (persisted) => ({
        templates: normalizePromptTemplates(persistedTemplates(persisted)),
        builtinSeeded: (persisted as { builtinSeeded?: unknown })?.builtinSeeded === true,
      }),
      merge: (persisted, current) => ({
        ...current,
        templates: normalizePromptTemplates(persistedTemplates(persisted)),
        builtinSeeded: (persisted as { builtinSeeded?: unknown })?.builtinSeeded === true,
      }),
    },
  ),
);
