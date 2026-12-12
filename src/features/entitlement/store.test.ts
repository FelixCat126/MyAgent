import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRegisteredPackEntitlementCodesForTests, featurePackId, packEntitlementCode } from './packPolicy';
import { entitlementSnapshotForPack, useEntitlementStore } from './store';
import type { EntitlementFeature } from './types';

function snapshot(code: EntitlementFeature) {
  return { mode: 'subscription' as const, code, status: 'active' as const, active: true, message: '有效', lastValidatedAt: 1 };
}

beforeEach(() => {
  clearRegisteredPackEntitlementCodesForTests();
  useEntitlementStore.setState({ snapshot: undefined, snapshots: {}, mode: 'community', serviceConfigured: false, loaded: false });
});

afterEach(() => {
  vi.restoreAllMocks();
  clearRegisteredPackEntitlementCodesForTests();
});

describe('dynamic entitlement store', () => {
  it('keeps registered and explicitly refreshed pack codes in later no-argument refreshes', async () => {
    const getMany = vi.spyOn(window.electron, 'entitlementGetMany').mockImplementation(async (codes) => codes.map(snapshot));
    useEntitlementStore.getState().registerPackCodes(['tax-review-cn']);
    await useEntitlementStore.getState().refresh();
    expect(getMany).toHaveBeenLastCalledWith(['lawyer-cn', 'finance-cn', 'ip-cn', 'medical-research-cn', 'tax-review-cn']);
    expect(entitlementSnapshotForPack(useEntitlementStore.getState(), 'tax-review-cn')?.active).toBe(true);
    await useEntitlementStore.getState().refresh(['field-audit-cn']);
    expect(getMany).toHaveBeenLastCalledWith(['lawyer-cn', 'finance-cn', 'ip-cn', 'medical-research-cn', 'tax-review-cn', 'field-audit-cn']);
    getMany.mockClear();
    await useEntitlementStore.getState().refresh();
    expect(getMany).toHaveBeenCalledWith(['lawyer-cn', 'finance-cn', 'ip-cn', 'medical-research-cn', 'tax-review-cn', 'field-audit-cn']);
  });

  it('keeps legacy custom packs on base and registers signed catalog packs explicitly', () => {
    expect(packEntitlementCode('')).toBe('base');
    expect(packEntitlementCode('researcher')).toBe('base');
    expect(packEntitlementCode('code-reviewer')).toBe('base');
    expect(packEntitlementCode('legacy-custom')).toBe('base');
    useEntitlementStore.getState().registerPackCodes(['tax-review-cn']);
    expect(packEntitlementCode('tax-review-cn')).toBe('tax-review-cn');
    expect(featurePackId('tax.reconcile')).toBe('tax.reconcile');
    expect(featurePackId('legal.intake')).toBe('lawyer-cn');
    expect(() => packEntitlementCode('../base')).toThrow('无效');
    expect(() => useEntitlementStore.getState().registerPackCodes(['constructor'])).toThrow('无效');
  });
});
