import { describe, expect, it } from 'vitest';
import {
  getWorkspaceValue,
  parseWorkspacePath,
  setWorkspaceValue,
} from './workspaceData';

describe('workspaceData root paths', () => {
  it('treats $ as the root instead of a literal $ property', () => {
    const root = { rows: [{ name: '原始行' }] };

    expect(parseWorkspacePath('$')).toEqual([]);
    expect(parseWorkspacePath('$.rows[0].name')).toEqual(['rows', 0, 'name']);
    expect(getWorkspaceValue(root, '$')).toBe(root);
    expect(getWorkspaceValue(root, '$.rows[0].name')).toBe('原始行');

    expect(setWorkspaceValue(root, '$', '标量')).toBe('标量');
    expect(setWorkspaceValue(root, '$.rows[0].name', '新行')).toEqual({ rows: [{ name: '新行' }] });
    expect(root.rows[0].name).toBe('原始行');
  });

  it('reads and writes scalar array items without wrapping them in a $ record', () => {
    const items = ['alpha'];
    expect(getWorkspaceValue(items[0], '$')).toBe('alpha');
    expect(setWorkspaceValue(items[0], '$', 'beta')).toBe('beta');
    expect(setWorkspaceValue([], '$[0]', 'alpha')).toEqual(['alpha']);
  });
});
