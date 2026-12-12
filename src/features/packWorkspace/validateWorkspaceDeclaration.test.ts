import { describe, expect, it } from 'vitest';
import {
  validateWorkspaceDeclaration,
  WORKSPACE_DECLARATION_LIMITS,
} from './validateWorkspaceDeclaration';

function validDeclaration(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    views: [{
      id: 'intake',
      label: '信息录入',
      description: '仅填写职业任务所需的信息。',
      controls: [{ kind: 'text', id: 'title', label: '标题', path: 'matter.title', required: true }],
    }],
    actions: [{ id: 'run-intake', label: '运行', operation: 'run', viewId: 'intake' }],
  };
}

describe('validateWorkspaceDeclaration', () => {
  it('accepts a versioned, whitelisted declaration', () => {
    expect(validateWorkspaceDeclaration(validDeclaration())).toEqual([]);
  });

  it('accepts result-table with table columns and enforces the same strict whitelist', () => {
    const declaration = validDeclaration();
    (declaration.views as Array<Record<string, unknown>>)[0].controls = [{
      kind: 'result-table', id: 'result-rows', label: '只读结果', path: 'output.result.rows',
      columns: [{ key: 'name', label: '名称', path: 'source.name' }],
    }];
    expect(validateWorkspaceDeclaration(declaration)).toEqual([]);

    const control = (declaration.views as Array<Record<string, unknown>>)[0].controls as Array<Record<string, unknown>>;
    control[0].required = true;
    control[0].onChange = 'javascript:alert(1)';
    control[0].columns = [
      { key: 'duplicate', label: '重复列', path: 'safe' },
      { key: 'duplicate', label: '危险列', path: '__proto__.polluted' },
    ];
    const issues = validateWorkspaceDeclaration(declaration);
    expect(issues.some((issue) => issue.includes('required is not in the declaration whitelist'))).toBe(true);
    expect(issues.some((issue) => issue.includes('onChange is not in the declaration whitelist'))).toBe(true);
    expect(issues.some((issue) => issue.includes('key is invalid or duplicated'))).toBe(true);
    expect(issues.some((issue) => issue.includes('path is not a safe declarative data path'))).toBe(true);
  });

  it('rejects missing or empty result-table columns', () => {
    const declaration = validDeclaration();
    (declaration.views as Array<Record<string, unknown>>)[0].controls = [{
      kind: 'result-table', id: 'result-rows', label: '只读结果', path: 'rows', columns: [],
    }];
    expect(validateWorkspaceDeclaration(declaration)).toContain('declaration.views[0].controls[0].columns must contain 1-128 entries');
  });

  it('accepts a strict chat trigger and a plain Excel range placeholder', () => {
    const declaration = validDeclaration();
    declaration.chat = { executionId: 'intake.run', actionId: 'run-intake', attachments: true, urls: false };
    (declaration.views as Array<Record<string, unknown>>)[0].controls = [{
      kind: 'text', id: 'range', label: '表格范围', path: 'range', placeholder: 'A1:H1000',
    }];
    expect(validateWorkspaceDeclaration(declaration)).toEqual([]);
    (declaration.chat as Record<string, unknown>).attachments = 'yes';
    expect(validateWorkspaceDeclaration(declaration)).toContain('declaration.chat attachments/urls must be boolean');
  });

  it('rejects unknown fields, non-whitelisted controls and executable values', () => {
    const declaration = validDeclaration();
    const view = declaration.views as Array<Record<string, unknown>>;
    const controls = view[0].controls as Array<Record<string, unknown>>;
    controls[0].onClick = () => 'execute';
    controls.push({ kind: 'iframe', id: 'frame', label: '网页', path: 'frame' });
    declaration.render = '<script>alert(1)</script>';

    const issues = validateWorkspaceDeclaration(declaration);
    expect(issues.some((issue) => issue.includes('whitelist'))).toBe(true);
    expect(issues.some((issue) => issue.includes('event function'))).toBe(true);
    expect(issues.some((issue) => issue.includes('functions and executable values'))).toBe(true);
    expect(issues.some((issue) => issue.includes('HTML'))).toBe(true);
  });

  it.each([
    '<img src=x onerror=alert(1)>',
    'javascript:alert(1)',
    'https://example.com/arbitrary',
    'custom+scheme://host/path',
    'onclick=alert(1)',
    'const execute = () => window.document',
  ])('rejects HTML, JavaScript, URLs and inline handlers in declaration text: %s', (label) => {
    const declaration = validDeclaration();
    const view = declaration.views as Array<Record<string, unknown>>;
    (view[0].controls as Array<Record<string, unknown>>)[0].label = label;
    expect(validateWorkspaceDeclaration(declaration).length).toBeGreaterThan(0);
  });

  it('rejects unsafe paths, duplicate IDs and invalid action references', () => {
    const declaration = validDeclaration();
    const views = declaration.views as Array<Record<string, unknown>>;
    const controls = views[0].controls as Array<Record<string, unknown>>;
    controls[0].path = '__proto__.polluted';
    controls.push({ kind: 'text', id: 'title', label: '重复 ID', path: 'constructor.name' });
    views.push({ ...views[0], controls: [] });
    (declaration.actions as Array<Record<string, unknown>>)[0].viewId = 'missing-view';
    (declaration.actions as Array<Record<string, unknown>>)[0].operation = 'delete';

    const issues = validateWorkspaceDeclaration(declaration);
    expect(issues.some((issue) => issue.includes('safe declarative data path'))).toBe(true);
    expect(issues.some((issue) => issue.includes('invalid or duplicated'))).toBe(true);
    expect(issues.some((issue) => issue.includes('unknown view'))).toBe(true);
    expect(issues.some((issue) => issue.includes('run, revise, review, deliver'))).toBe(true);
  });

  it('enforces declaration size and array nesting limits', () => {
    const oversized = validDeclaration();
    (oversized.views as Array<Record<string, unknown>>)[0].description = 'x'.repeat(WORKSPACE_DECLARATION_LIMITS.maxBytes);
    expect(validateWorkspaceDeclaration(oversized).some((issue) => issue.includes('size limit'))).toBe(true);

    let control: Record<string, unknown> = { kind: 'text', id: 'leaf', label: '叶子', path: 'leaf' };
    for (let index = 0; index <= WORKSPACE_DECLARATION_LIMITS.maxArrayNesting; index += 1) {
      control = {
        kind: 'array', id: `array-${index}`, label: `数组 ${index}`, path: `array${index}`, itemFields: [control],
      };
    }
    const nested = validDeclaration();
    (nested.views as Array<Record<string, unknown>>)[0].controls = [control];
    expect(validateWorkspaceDeclaration(nested).some((issue) => issue.includes('nesting limit'))).toBe(true);
  });

  it('rejects cycles, unsupported schema versions and invalid source picker options', () => {
    const cyclic = validDeclaration();
    cyclic.self = cyclic;
    expect(validateWorkspaceDeclaration(cyclic).some((issue) => issue.includes('circular'))).toBe(true);

    const invalid = validDeclaration();
    invalid.schemaVersion = 2;
    (invalid.views as Array<Record<string, unknown>>)[0].controls = [{
      kind: 'source-picker', id: 'source', label: '来源', path: 'sources', accept: ['exe', 'pdf', 'pdf'],
    }];
    const issues = validateWorkspaceDeclaration(invalid);
    expect(issues).toContain('declaration.schemaVersion must be 1');
    expect(issues.some((issue) => issue.includes('unsupported file type'))).toBe(true);
  });
});
