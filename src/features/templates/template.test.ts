import { describe, expect, it } from 'vitest';
import { searchPromptTemplates } from './search';
import {
  createPromptTemplate,
  DEFAULT_PROMPT_TEMPLATE_BINDING,
  extractVariables,
  normalizePromptTemplate,
  normalizePromptTemplates,
  PromptTemplateValidationError,
  renderPromptTemplate,
  resolveTemplateVariables,
  validatePromptTemplate,
} from './template';
import type { CreatePromptTemplateInput, PromptTemplate } from './types';

function template(
  body: string,
  variables?: CreatePromptTemplateInput['variables'],
): PromptTemplate {
  return createPromptTemplate({
    id: 'template-1',
    name: '测试模板',
    body,
    variables,
    createdAt: 1,
  });
}

describe('模板变量提取', () => {
  it('同时支持单双花括号，修剪名称并按首次出现顺序去重', () => {
    expect(
      extractVariables('案件 {案件名称}；再次 {{案件名称}}；被告 {{ 被告 }}；{第三人}'),
    ).toEqual(['案件名称', '被告', '第三人']);
  });

  it('忽略转义、空变量和不完整占位符', () => {
    expect(
      extractVariables(
        '\\{escaped} \\{{alsoEscaped}} {visible} {} { } {{broken} {bad\nname}',
      ),
    ).toEqual(['visible']);
  });

  it('偶数反斜杠不转义变量，奇数反斜杠转义变量', () => {
    expect(extractVariables('\\\\{active} \\{literal} \\\\{again}')).toEqual([
      'active',
      'again',
    ]);
  });

  it('将旧字符串变量和变量元数据合并，并移除正文外的旧变量', () => {
    expect(
      resolveTemplateVariables('{a}{{b}}{c}', [
        { name: 'a', required: false },
        { name: 'b', defaultValue: '默认 B' },
        'c',
        { name: 'stale', required: false },
      ]),
    ).toEqual([
      { name: 'a', required: false },
      { name: 'b', required: true, defaultValue: '默认 B' },
      { name: 'c', required: true },
    ]);
  });

  it('重复元数据以第一份有效定义为准', () => {
    expect(
      resolveTemplateVariables('{a}', [
        { name: 'a', required: false, defaultValue: 'first' },
        { name: 'a', required: true, defaultValue: 'second' },
      ]),
    ).toEqual([{ name: 'a', required: false, defaultValue: 'first' }]);
  });
});

describe('模板渲染与校验', () => {
  it('替换所有重复变量，同时将转义占位符还原为字面量', () => {
    const input = template('\\{literal} {name}/{{name}} \\{{literal}}');
    expect(renderPromptTemplate(input, { name: 'Alice' })).toBe(
      '{literal} Alice/Alice {{literal}}',
    );
  });

  it('偶数反斜杠渲染为一个字面反斜杠和变量值', () => {
    expect(renderPromptTemplate('\\\\{name}', { name: 'Bob' })).toBe('\\Bob');
  });

  it('必填变量使用传入值，可选变量缺省为空，默认值兜底', () => {
    const input = template('{required}|{optional}|{withDefault}', [
      { name: 'required' },
      { name: 'optional', required: false },
      { name: 'withDefault', defaultValue: 'fallback' },
    ]);
    expect(renderPromptTemplate(input, { required: 'yes' })).toBe('yes||fallback');
    expect(
      renderPromptTemplate(input, { required: 'yes', withDefault: '' }),
    ).toBe('yes||fallback');
    expect(
      renderPromptTemplate(input, { required: 'yes', withDefault: null }),
    ).toBe('yes||fallback');
  });

  it('默认值本身可以满足必填要求', () => {
    expect(renderPromptTemplate('{name}', {}, [{ name: 'name', defaultValue: '匿名' }])).toBe(
      '匿名',
    );
  });

  it('数字、false 和空白字符串均按已提供值处理', () => {
    expect(renderPromptTemplate('{zero}/{flag}/{space}', { zero: 0, flag: false, space: ' ' })).toBe(
      '0/false/ ',
    );
  });

  it('校验会列出所有缺失必填变量，额外值不影响结果', () => {
    const input = template('{a}{b}{c}', [
      'a',
      { name: 'b', required: false },
      'c',
    ]);
    expect(validatePromptTemplate(input, { b: 'optional', extra: 'ignored' })).toEqual({
      valid: false,
      missingVariables: ['a', 'c'],
    });
    expect(
      validatePromptTemplate(input, { a: 'A', c: 'C', extra: 'ignored' }),
    ).toEqual({ valid: true, missingVariables: [] });
  });

  it('缺失必填变量时抛出带变量列表的校验错误', () => {
    const input = template('{a}{{b}}');
    let thrown: unknown;
    try {
      renderPromptTemplate(input, { a: '' });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(PromptTemplateValidationError);
    expect((thrown as PromptTemplateValidationError).missingVariables).toEqual(['a', 'b']);
    expect((thrown as Error).message).toContain('a');
  });

  it('变量值中的占位符不会被二次渲染，畸形占位符保持原样', () => {
    expect(
      renderPromptTemplate('{name} {optional} {{broken}', {
        name: '{other}',
        optional: 'ok',
      }),
    ).toBe('{other} ok {{broken}');
  });
});

describe('模板缺省归一化', () => {
  it('为旧模板补齐收藏、标签、变量、绑定和时间字段', () => {
    expect(
      normalizePromptTemplate(
        {
          id: ' legacy ',
          name: '旧模板',
          body: '{案件名称}/{{摘要}}',
          variables: ['案件名称', { name: '摘要', defaultValue: '无' }],
        },
        123,
      ),
    ).toEqual({
      id: 'legacy',
      name: '旧模板',
      body: '{案件名称}/{{摘要}}',
      tags: [],
      favorite: false,
      variables: [
        { name: '案件名称', required: true },
        { name: '摘要', required: true, defaultValue: '无' },
      ],
      binding: DEFAULT_PROMPT_TEMPLATE_BINDING,
      createdAt: 123,
      updatedAt: 123,
    });
  });

  it('保留有效绑定并归一化标签，非法枚举使用安全默认值', () => {
    const normalized = normalizePromptTemplate(
      {
        id: 'binding',
        name: '绑定',
        body: '',
        tags: [' work ', 'work', '', 1, '法律'],
        favorite: true,
        binding: {
          modelId: ' model-1 ',
          knowledgeMode: 'workspace',
          knowledgeRootPath: '/cases',
          outputFormat: 'json',
        },
        createdAt: 10,
        updatedAt: 20,
      },
      999,
    );
    expect(normalized).toMatchObject({
      tags: ['work', '法律'],
      favorite: true,
      binding: {
        modelId: 'model-1',
        knowledgeMode: 'workspace',
        knowledgeRootPath: '/cases',
        outputFormat: 'json',
      },
      createdAt: 10,
      updatedAt: 20,
    });
    expect(
      normalizePromptTemplate({ body: '', binding: { knowledgeMode: 'bad', outputFormat: 'bad' } })
        ?.binding,
    ).toEqual(DEFAULT_PROMPT_TEMPLATE_BINDING);
  });

  it('过滤非对象旧记录，创建时校验 name/body 类型', () => {
    expect(normalizePromptTemplates([null, 'bad', { id: 'ok', name: 'OK', body: '' }], 5)).toHaveLength(1);
    expect(() => createPromptTemplate({ name: 'missing body' } as never)).toThrow(TypeError);
  });
});

describe('模板搜索', () => {
  const templates = [
    createPromptTemplate({ id: 'a', name: 'Alpha', body: 'hello', tags: ['Work'] }),
    createPromptTemplate({ id: 'b', name: '第二', body: '包含案件名称', tags: [] }),
    createPromptTemplate({ id: 'c', name: 'other', body: 'LEGAL Analysis', tags: [] }),
  ];

  it('搜索名称、正文和标签，忽略大小写及查询首尾空白', () => {
    expect(searchPromptTemplates(templates, ' alpha ').map((item) => item.id)).toEqual(['a']);
    expect(searchPromptTemplates(templates, 'work').map((item) => item.id)).toEqual(['a']);
    expect(searchPromptTemplates(templates, '案件').map((item) => item.id)).toEqual(['b']);
    expect(searchPromptTemplates(templates, 'legal').map((item) => item.id)).toEqual(['c']);
  });

  it('空查询返回保持原顺序的新数组，不匹配时返回空数组', () => {
    const all = searchPromptTemplates(templates, '  ');
    expect(all).toEqual(templates);
    expect(all).not.toBe(templates);
    expect(searchPromptTemplates(templates, 'not-found')).toEqual([]);
  });
});
