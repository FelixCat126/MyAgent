import { describe, expect, it } from 'vitest';
import { professionalPackAccess } from './packAccess';
import type { EntitlementSnapshot, EntitlementStatus } from './types';

function snapshot(status: EntitlementStatus, active = false): EntitlementSnapshot {
  return {
    mode: 'subscription',
    code: 'finance-cn',
    status,
    active,
    message: `${status}详情`,
    lastValidatedAt: 1,
  };
}

describe('professionalPackAccess', () => {
  it.each([
    ['missing', '未订阅'],
    ['expired', '授权已到期'],
    ['revoked', '授权已撤销'],
    ['invalid', '授权无效'],
    ['unavailable', '授权暂不可用'],
  ] as const)('keeps %s locked with its own state and label', (status, label) => {
    expect(professionalPackAccess('finance-cn', snapshot(status), true)).toEqual({
      state: status,
      label,
      locked: true,
      detail: `${status}详情`,
    });
  });

  it('keeps active, loading, included and paused behavior unchanged', () => {
    expect(professionalPackAccess('finance-cn', snapshot('grace', true), true)).toMatchObject({ state: 'active', label: '授权有效', locked: false });
    expect(professionalPackAccess('finance-cn', undefined, false)).toMatchObject({ state: 'loading', locked: true });
    expect(professionalPackAccess('researcher', undefined, true)).toMatchObject({ state: 'included', locked: false });
    expect(professionalPackAccess('finance-cn', snapshot('active', true), true, false)).toMatchObject({ state: 'disabled', locked: true });
  });
});
