import { useCallback } from 'react';
import { useSettingStore } from '../../store/settingStore';
import type { Locale } from '../../i18n/types';

const zh = {
  library: '模板库',
  openLibrary: '选择提示词模板',
  newTemplate: '新建模板',
  editTemplate: '编辑模板',
  search: '搜索模板',
  favorites: '收藏',
  favorite: '收藏模板',
  unfavorite: '取消收藏',
  empty: '还没有模板，先新建一个吧。',
  noResults: '没有匹配的模板',
  name: '模板名称',
  body: '模板正文',
  tags: '标签',
  tagsPlaceholder: '用逗号分隔，例如：法律，分析',
  variables: '变量设置',
  noVariables: '正文中使用 {变量名} 或 {{变量名}} 后会显示在这里。',
  required: '必填',
  optional: '可选',
  defaultValue: '默认值',
  modelBinding: '绑定模型',
  followModel: '发送时使用当前模型',
  knowledgeBinding: '知识库模式',
  knowledgeOff: '关闭',
  knowledgeWorkspace: '工作区',
  knowledgeVector: '向量检索',
  knowledgeRoot: '知识根路径',
  outputFormat: '输出格式',
  markdown: 'Markdown',
  text: '纯文本',
  json: 'JSON',
  save: '保存模板',
  cancel: '取消',
  delete: '删除',
  edit: '编辑',
  confirmDelete: '确定删除模板「{name}」吗？',
  nameRequired: '请填写模板名称',
  bodyRequired: '请填写模板正文',
  pickerTitle: '套用提示词模板',
  variableTitle: '填写「{name}」的变量',
  variableDescription: '应用后只会填入输入框，不会自动发送。',
  apply: '套用模板',
  clearBinding: '清除模板绑定',
  boundTemplate: '已绑定模板：{name}',
  kindTemplate: '模板',
  close: '关闭',
} as const;

export type TemplateI18nKey = keyof typeof zh;
export type TemplateTranslate = (
  key: TemplateI18nKey,
  params?: Record<string, string | number>,
) => string;

const en: Record<TemplateI18nKey, string> = {
  library: 'Prompt templates',
  openLibrary: 'Choose a prompt template',
  newTemplate: 'New template',
  editTemplate: 'Edit template',
  search: 'Search templates',
  favorites: 'Favorites',
  favorite: 'Favorite template',
  unfavorite: 'Remove from favorites',
  empty: 'No templates yet. Create one to get started.',
  noResults: 'No matching templates',
  name: 'Template name',
  body: 'Template body',
  tags: 'Tags',
  tagsPlaceholder: 'Comma separated, e.g. legal, analysis',
  variables: 'Variables',
  noVariables: 'Use {name} or {{name}} in the body to add variables.',
  required: 'Required',
  optional: 'Optional',
  defaultValue: 'Default value',
  modelBinding: 'Bound model',
  followModel: 'Use the active model when sending',
  knowledgeBinding: 'Knowledge mode',
  knowledgeOff: 'Off',
  knowledgeWorkspace: 'Workspace',
  knowledgeVector: 'Vector search',
  knowledgeRoot: 'Knowledge root path',
  outputFormat: 'Output format',
  markdown: 'Markdown',
  text: 'Plain text',
  json: 'JSON',
  save: 'Save template',
  cancel: 'Cancel',
  delete: 'Delete',
  edit: 'Edit',
  confirmDelete: 'Delete template “{name}”?',
  nameRequired: 'Enter a template name',
  bodyRequired: 'Enter a template body',
  pickerTitle: 'Apply a prompt template',
  variableTitle: 'Fill variables for “{name}”',
  variableDescription: 'Applying only fills the composer. It does not send automatically.',
  apply: 'Apply template',
  clearBinding: 'Clear template binding',
  boundTemplate: 'Bound template: {name}',
  kindTemplate: 'Template',
  close: 'Close',
};

export function translateTemplate(
  locale: Locale,
  key: TemplateI18nKey,
  params: Record<string, string | number> = {},
): string {
  let text: string = locale === 'en' ? en[key] : zh[key];
  for (const [name, value] of Object.entries(params)) {
    text = text.split(`{${name}}`).join(String(value));
  }
  return text;
}

/** 模板功能独立字典，避免修改全局 i18n 资源。 */
export function useTemplateI18n(): { t: TemplateTranslate; locale: Locale } {
  const locale = useSettingStore((state) => state.locale);
  const t = useCallback<TemplateTranslate>(
    (key, params) => translateTemplate(locale, key, params),
    [locale],
  );
  return { t, locale };
}
