import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { injectRolePackMessages, primeRolePackRouting, rolePackRouteKind } from './rolePackContext';
import { useChatStore } from '../store/chatStore';
import { useEntitlementStore } from '../features/entitlement/store';
import type { Message } from '../types';
import { clearRegisteredPackEntitlementCodesForTests } from '../features/entitlement/packPolicy';

const lawyer = {
  id: 'lawyer-cn', version: '1.0.0', apiVersion: '1.0.0', name: '律师', description: '',
  instructions: { system: '按法律事实和证据分析，不提供未核验的法律结论。', guidelines: ['保留原始来源。'] },
  intents: [], schemas: {}, workflows: [{ id: 'contract-review', name: '合同复核', description: '', ref: 'contract-review', steps: [] }],
  tools: [], capabilities: [], permissions: [], templates: [], checks: [], evalCases: [],
  routing: { kind: 'legal' as const, includes: ['合同', '违约责任'] },
};
const record = { id: 'lawyer-cn', activeVersion: '1.0.0', manifest: lawyer, source: 'builtin' as const, versionCount: 1, installedAt: 1, updatedAt: 1, grantedPermissions: [] };

beforeEach(async () => {
  clearRegisteredPackEntitlementCodesForTests();
  useEntitlementStore.setState({ snapshot: undefined, snapshots: {}, mode: 'community', serviceConfigured: false, loaded: false });
  await useEntitlementStore.getState().refresh();
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null });
  vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([record]);
  primeRolePackRouting([record]);
});

afterEach(() => {
  vi.restoreAllMocks();
  clearRegisteredPackEntitlementCodesForTests();
});

describe('role pack context', () => {
  it('injects only mounted role instructions and leaves general chat unchanged after disable', async () => {
    const id = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(id, ['lawyer-cn']);
    const user: Message = { id: 'u', role: 'user', content: '比较合同', timestamp: 1, model: '' };
    const mounted = await injectRolePackMessages([user], id, false);
    expect(mounted[0].role).toBe('system');
    expect(mounted[0].content).toContain('按法律事实和证据分析');
    expect(mounted[0].content).toContain('合同复核');
    useChatStore.getState().setSessionRolePacks(id, []);
    const general = await injectRolePackMessages([user], id, false);
    expect(general).toEqual([user]);
  });

  it('routes legal intent only when lawyer pack is mounted', () => {
    expect(rolePackRouteKind(['lawyer-cn'], '比较合同和违约责任', false)).toBe('legal');
    expect(rolePackRouteKind([], '比较合同和违约责任', false)).toBeUndefined();
    expect(rolePackRouteKind(['code-reviewer'], '写一段代码', false)).toBe('code');
  });

  it('does not inject legal instructions or legal routing after entitlement expires', async () => {
    vi.spyOn(window.electron, 'entitlementGet').mockResolvedValue({ mode: 'subscription', code: 'lawyer-cn', status: 'expired', active: false, message: '已到期', lastValidatedAt: Date.now() });
    vi.spyOn(window.electron, 'entitlementGetMany').mockImplementation(async (codes) => codes.map((code) => ({ mode: 'subscription' as const, code, status: code === 'lawyer-cn' ? 'expired' as const : 'active' as const, active: code !== 'lawyer-cn', message: code === 'lawyer-cn' ? '已到期' : '有效', lastValidatedAt: Date.now() })));
    const id = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(id, ['lawyer-cn']);
    const user: Message = { id: 'u', role: 'user', content: '比较合同和违约责任', timestamp: 1, model: '' };
    expect(await injectRolePackMessages([user], id, false)).toEqual([user]);
    expect(rolePackRouteKind(['lawyer-cn'], user.content, false)).toBeUndefined();
  });

  it('does not silently fall back to a general answer when a selected pack is missing', async () => {
    vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([]);
    const id = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(id, ['lawyer-cn']);
    const user: Message = { id: 'u', role: 'user', content: '整理历史合同', timestamp: 1, model: '' };
    await expect(injectRolePackMessages([user], id, false)).rejects.toThrow('尚未安装');
    expect(useChatStore.getState().sessions[0].rolePackIds).toEqual(['lawyer-cn']);
  });

  it('does not inject an expired finance pack while preserving the session selection', async () => {
    const financeManifest = { ...lawyer, id: 'finance-cn', name: '财务', instructions: { ...lawyer.instructions, system: '仅按精确金额对账' } };
    vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([{ ...record, id: 'finance-cn', manifest: financeManifest }]);
    vi.spyOn(window.electron, 'entitlementGetMany').mockImplementation(async (codes) => codes.map((code) => ({ mode: 'subscription' as const, code, status: code === 'finance-cn' ? 'expired' as const : 'active' as const, active: code !== 'finance-cn', message: code === 'finance-cn' ? '已到期' : '有效', lastValidatedAt: 1 })));
    const id = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(id, ['finance-cn']);
    const user: Message = { id: 'u', role: 'user', content: '核对流水', timestamp: 1, model: '' };
    expect(await injectRolePackMessages([user], id, false)).toEqual([user]);
    expect(useChatStore.getState().sessions[0].rolePackIds).toEqual(['finance-cn']);
  });

  it('registers an official dynamic pack and loads its snapshot before restoring an old session', async () => {
    const dynamicManifest = { ...lawyer, id: 'tax-review-cn', name: '税务复核', instructions: { ...lawyer.instructions, system: '按税务凭证复核。' } };
    vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([{ ...record, id: 'tax-review-cn', source: 'official', manifest: dynamicManifest }]);
    const getMany = vi.spyOn(window.electron, 'entitlementGetMany').mockImplementation(async (codes) => codes.map((code) => ({
      mode: 'subscription' as const, code, status: 'active' as const, active: true, message: '有效', lastValidatedAt: 1,
    })));
    const id = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(id, ['tax-review-cn']);
    const user: Message = { id: 'u', role: 'user', content: '复核历史凭证', timestamp: 1, model: '' };

    const mounted = await injectRolePackMessages([user], id, false);

    expect(mounted[0].content).toContain('按税务凭证复核');
    expect(getMany.mock.calls.some(([codes]) => codes.includes('tax-review-cn'))).toBe(true);
    expect(useEntitlementStore.getState().snapshots['tax-review-cn']?.active).toBe(true);
    expect(useChatStore.getState().sessions[0].rolePackIds).toEqual(['tax-review-cn']);
  });

  it('does not inject an official dynamic pack when its restored snapshot is missing', async () => {
    const dynamicManifest = { ...lawyer, id: 'tax-review-cn', name: '税务复核', instructions: { ...lawyer.instructions, system: '不应注入的专业指令。' } };
    vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([{ ...record, id: 'tax-review-cn', source: 'official', manifest: dynamicManifest }]);
    vi.spyOn(window.electron, 'entitlementGetMany').mockImplementation(async (codes) => codes.map((code) => ({
      mode: 'subscription' as const, code, status: code === 'tax-review-cn' ? 'missing' as const : 'active' as const,
      active: code !== 'tax-review-cn', message: code === 'tax-review-cn' ? '未订阅' : '有效', lastValidatedAt: 1,
    })));
    const id = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(id, ['tax-review-cn']);
    const user: Message = { id: 'u', role: 'user', content: '继续历史复核', timestamp: 1, model: '' };

    expect(await injectRolePackMessages([user], id, false)).toEqual([user]);
    expect(useEntitlementStore.getState().snapshots['tax-review-cn']?.active).toBe(false);
    expect(useChatStore.getState().sessions[0].rolePackIds).toEqual(['tax-review-cn']);
  });

  it('keeps ordinary custom role restoration on base without requesting a pack subscription', async () => {
    const customManifest = { ...lawyer, id: 'legacy-custom', name: '自定义角色', instructions: { ...lawyer.instructions, system: '保留普通自定义角色上下文。' } };
    vi.spyOn(window.electron, 'rolePacksList').mockResolvedValue([{ ...record, id: 'legacy-custom', source: 'installed', manifest: customManifest }]);
    const getMany = vi.spyOn(window.electron, 'entitlementGetMany');
    const id = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(id, ['legacy-custom']);
    const user: Message = { id: 'u', role: 'user', content: '继续旧会话', timestamp: 1, model: '' };

    const mounted = await injectRolePackMessages([user], id, false);

    expect(mounted[0].content).toContain('保留普通自定义角色上下文');
    expect(getMany).not.toHaveBeenCalled();
    expect(useChatStore.getState().sessions[0].rolePackIds).toEqual(['legacy-custom']);
  });
});
