import type { PromptTemplate } from './types';

/** 在名称、正文和标签中做去首尾空白、忽略大小写的子串搜索，保持原顺序。 */
export function searchPromptTemplates(
  templates: readonly PromptTemplate[],
  query: string,
): PromptTemplate[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [...templates];
  return templates.filter((template) =>
    [template.name, template.body, ...template.tags].some((field) =>
      field.toLocaleLowerCase().includes(needle),
    ),
  );
}
