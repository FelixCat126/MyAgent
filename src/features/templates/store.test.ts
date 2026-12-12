import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/zustandFileStorage', async () => {
  const { createJSONStorage } = await import('zustand/middleware');
  return {
    zustandPersistJson: createJSONStorage(() => localStorage),
    flushZustandFilePersist: async () => {},
  };
});

import {
  PROMPT_TEMPLATE_STORAGE_KEY,
  PROMPT_TEMPLATE_STORE_VERSION,
  usePromptTemplateStore,
} from './store';
import type { PromptTemplate } from './types';

const store = () => usePromptTemplateStore.getState();

function create(id: string, body = '{name}'): PromptTemplate {
  return store().createTemplate({
    id,
    name: `模板 ${id}`,
    body,
    createdAt: 10,
  });
}

describe('promptTemplateStore CRUD 与收藏', () => {
  beforeEach(() => {
    localStorage.removeItem(PROMPT_TEMPLATE_STORAGE_KEY);
    usePromptTemplateStore.setState({ templates: [], builtinSeeded: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(PROMPT_TEMPLATE_STORAGE_KEY);
  });

  it('创建时生成 id/时间并应用缺省值，保留完整绑定', () => {
    vi.spyOn(Date, 'now').mockReturnValue(100);
    const created = store().createTemplate({
      name: '案件分析',
      body: '分析 {案件名称}',
      tags: [' 法律 ', '法律', ''],
      binding: {
        modelId: 'model-a',
        knowledgeMode: 'vector',
        knowledgeRootPath: '/cases',
        outputFormat: 'json',
      },
    });
    expect(created.id).toEqual(expect.any(String));
    expect(created.id.length).toBeGreaterThan(0);
    expect(created).toMatchObject({
      name: '案件分析',
      favorite: false,
      tags: ['法律'],
      variables: [{ name: '案件名称', required: true }],
      binding: {
        modelId: 'model-a',
        knowledgeMode: 'vector',
        knowledgeRootPath: '/cases',
        outputFormat: 'json',
      },
      createdAt: 100,
      updatedAt: 100,
    });
    expect(store().templates).toEqual([created]);
    expect(store().getTemplate(created.id)).toBe(created);
  });

  it('拒绝重复 id，且不修改已有列表', () => {
    create('same');
    const before = store().templates;
    expect(() => create('same', '{other}')).toThrow('same');
    expect(store().templates).toBe(before);
  });

  it('更新正文时保留变量配置、移除失效变量并合并绑定', () => {
    create('editable', '{a}{stale}');
    store().updateTemplate('editable', {
      variables: [
        { name: 'a', required: false },
        { name: 'stale', defaultValue: 'old' },
      ],
      binding: {
        modelId: 'model-a',
        knowledgeMode: 'workspace',
        knowledgeRootPath: '/workspace',
        outputFormat: 'text',
      },
    });
    vi.spyOn(Date, 'now').mockReturnValue(20);
    const updated = store().updateTemplate('editable', {
      name: '更新后',
      body: '{a}{{b}}',
      tags: ['new'],
      binding: { outputFormat: 'json' },
    });
    expect(updated).toMatchObject({
      id: 'editable',
      name: '更新后',
      body: '{a}{{b}}',
      tags: ['new'],
      variables: [{ name: 'a', required: false }, { name: 'b', required: true }],
      binding: {
        modelId: 'model-a',
        knowledgeMode: 'workspace',
        knowledgeRootPath: '/workspace',
        outputFormat: 'json',
      },
      createdAt: 10,
      updatedAt: 20,
    });
    expect(store().getTemplate('editable')).toBe(updated);
  });

  it('可通过 undefined 清除可选绑定字段，且不影响其他绑定', () => {
    create('binding');
    store().updateTemplate('binding', {
      binding: {
        modelId: 'model-a',
        knowledgeMode: 'workspace',
        knowledgeRootPath: '/cases',
      },
    });
    const updated = store().updateTemplate('binding', {
      binding: { modelId: undefined, knowledgeRootPath: undefined },
    });
    expect(updated?.binding).toEqual({
      knowledgeMode: 'workspace',
      outputFormat: 'markdown',
    });
  });

  it('更新不存在的模板返回 undefined 且不写状态', () => {
    create('only');
    const before = store().templates;
    expect(store().updateTemplate('missing', { name: 'none' })).toBeUndefined();
    expect(store().templates).toBe(before);
  });

  it('切换和显式设置收藏，未知 id 为无操作', () => {
    create('favorite');
    expect(store().toggleFavorite('favorite')?.favorite).toBe(true);
    expect(store().getTemplate('favorite')?.favorite).toBe(true);
    expect(store().setFavorite('favorite', false)?.favorite).toBe(false);
    expect(store().toggleFavorite('favorite')?.favorite).toBe(true);
    const before = store().templates;
    expect(store().toggleFavorite('missing')).toBeUndefined();
    expect(store().setFavorite('missing', true)).toBeUndefined();
    expect(store().templates).toBe(before);
  });

  it('删除返回是否删除成功，读取和搜索保持同步', () => {
    create('a');
    store().createTemplate({
      id: 'b',
      name: 'Legal Brief',
      body: '正文',
      tags: ['work'],
    });
    expect(store().searchTemplates('legal').map((item) => item.id)).toEqual(['b']);
    expect(store().searchTemplates('').map((item) => item.id)).toEqual(['a', 'b']);
    expect(store().deleteTemplate('a')).toBe(true);
    expect(store().deleteTemplate('a')).toBe(false);
    expect(store().getTemplate('a')).toBeUndefined();
    expect(store().templates.map((item) => item.id)).toEqual(['b']);
  });
});

describe('promptTemplateStore 持久化与旧数据兼容', () => {
  beforeEach(() => {
    localStorage.removeItem(PROMPT_TEMPLATE_STORAGE_KEY);
    usePromptTemplateStore.setState({ templates: [], builtinSeeded: false });
  });

  afterEach(() => {
    localStorage.removeItem(PROMPT_TEMPLATE_STORAGE_KEY);
  });

  it('使用指定存储名、版本和 zustandPersistJson，只持久化数据字段', () => {
    const options = usePromptTemplateStore.persist.getOptions();
    create('persisted');
    expect(options.name).toBe('prompt-template-storage');
    expect(options.version).toBe(PROMPT_TEMPLATE_STORE_VERSION);
    expect(options.storage).toBeDefined();
    const partial = options.partialize!(store()) as Record<string, unknown>;
    expect(partial).toEqual({ templates: store().templates, builtinSeeded: false });
    expect(partial.createTemplate).toBeUndefined();

    const saved = JSON.parse(localStorage.getItem(PROMPT_TEMPLATE_STORAGE_KEY)!);
    expect(saved.version).toBe(PROMPT_TEMPLATE_STORE_VERSION);
    expect(saved.state.templates.map((item: PromptTemplate) => item.id)).toEqual(['persisted']);
    expect(saved.state.createTemplate).toBeUndefined();
  });

  it('migrate 为无版本旧数据补齐缺省字段并保留变量默认值', () => {
    const options = usePromptTemplateStore.persist.getOptions();
    const migrated = options.migrate!(
      {
        templates: [
          {
            id: 'legacy',
            name: '旧模板',
            body: '{案件名称}/{{摘要}}',
            variables: ['案件名称', { name: '摘要', defaultValue: '无' }],
          },
        ],
      },
      0,
    ) as { templates: PromptTemplate[] };
    expect(migrated.templates).toHaveLength(1);
    expect(migrated.templates[0]).toMatchObject({
      id: 'legacy',
      tags: [],
      favorite: false,
      variables: [
        { name: '案件名称', required: true },
        { name: '摘要', required: true, defaultValue: '无' },
      ],
      binding: { knowledgeMode: 'off', outputFormat: 'markdown' },
    });
    expect(migrated.templates[0].createdAt).toEqual(expect.any(Number));
    expect(migrated.templates[0].updatedAt).toBe(migrated.templates[0].createdAt);
  });

  it('当前版本 merge 同样兼容缺字段数据，并保留 store actions', () => {
    const options = usePromptTemplateStore.persist.getOptions();
    const merged = options.merge!(
      { templates: [{ id: 'old', name: 'old', body: '{value}' }] },
      store(),
    ) as ReturnType<typeof store>;
    expect(merged.templates[0]).toMatchObject({
      favorite: false,
      tags: [],
      variables: [{ name: 'value', required: true }],
      binding: { knowledgeMode: 'off', outputFormat: 'markdown' },
    });
    expect(merged.createTemplate).toBe(store().createTemplate);
  });

  it('migrate 和 merge 能容忍空或损坏的外层状态', () => {
    const options = usePromptTemplateStore.persist.getOptions();
    expect(options.migrate!(undefined, 0)).toEqual({ templates: [], builtinSeeded: false });
    expect(options.merge!(null, store()).templates).toEqual([]);
    expect(options.migrate!({ templates: [null, 'bad'] }, 0)).toEqual({ templates: [], builtinSeeded: false });
  });

  it('内置模板只初始化一次，不在用户删除后反复回填', () => {
    const input = { id: 'builtin', name: '内置', body: '{name}', tags: [], variables: [] };
    store().ensureBuiltinTemplates([input]);
    expect(store().templates.map((template) => template.id)).toEqual(['builtin']);
    store().deleteTemplate('builtin');
    store().ensureBuiltinTemplates([input]);
    expect(store().templates).toEqual([]);
  });

  it('通过 persist.rehydrate 实际水合旧存档后仍可继续 CRUD', async () => {
    localStorage.setItem(
      PROMPT_TEMPLATE_STORAGE_KEY,
      JSON.stringify({
        state: {
          templates: [{ id: 'legacy', name: '旧', body: '{name}' }],
        },
        version: 0,
      }),
    );
    await usePromptTemplateStore.persist.rehydrate();
    expect(store().templates[0]).toMatchObject({
      id: 'legacy',
      favorite: false,
      variables: [{ name: 'name', required: true }],
      binding: { knowledgeMode: 'off', outputFormat: 'markdown' },
    });
    expect(store().updateTemplate('legacy', { favorite: true })?.favorite).toBe(true);
    expect(store().getTemplate('legacy')?.favorite).toBe(true);
  });
});
