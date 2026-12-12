import { create } from 'zustand';
import { packEntitlementCode, packEntitlementCodes, registerPackEntitlementCodes, type SubscriptionPackId } from './packPolicy';
import type { EntitlementMode, EntitlementSnapshot } from './types';

export type ProfessionalPackSnapshots = Partial<Record<SubscriptionPackId, EntitlementSnapshot>>;

interface EntitlementState {
  /** Compatibility alias for existing lawyer-only consumers. */
  snapshot?: EntitlementSnapshot;
  snapshots: ProfessionalPackSnapshots;
  mode: EntitlementMode;
  serviceConfigured: boolean;
  loaded: boolean;
  /** No argument loads built-in + registered/catalog codes; explicit codes are registered for later refreshes. */
  refresh: (codes?: readonly string[]) => Promise<EntitlementSnapshot>;
  registerPackCodes: (codes: readonly string[]) => void;
  authorizeRolePack: (id: string) => Promise<{ ok: boolean; error?: string }>;
}

let refreshInFlight: { key: string; promise: Promise<EntitlementSnapshot> } | undefined;

export function entitlementSnapshotForPack(state: Pick<EntitlementState, 'snapshot' | 'snapshots'>, id: string): EntitlementSnapshot | undefined {
  return id === 'lawyer-cn' ? state.snapshots['lawyer-cn'] ?? state.snapshot : state.snapshots[id];
}

export const useEntitlementStore = create<EntitlementState>((set, get) => ({
  mode: 'community',
  serviceConfigured: false,
  loaded: false,
  snapshots: {},
  refresh: async (additionalCodes = []) => {
    if (additionalCodes.length) registerPackEntitlementCodes(additionalCodes);
    const codes = packEntitlementCodes(additionalCodes);
    const key = JSON.stringify(codes);
    if (refreshInFlight?.key === key) return refreshInFlight.promise;
    const promise = (async () => {
      const [snapshots, mode] = await Promise.all([
        window.electron.entitlementGetMany(codes),
        window.electron.entitlementMode(),
      ]);
      const returned = new Map(snapshots.map((snapshot) => [snapshot.code, snapshot]));
      const byPack = Object.fromEntries(codes.flatMap((id) => {
        const snapshot = returned.get(id);
        return snapshot ? [[id, snapshot]] : [];
      })) as ProfessionalPackSnapshots;
      const lawyer = byPack['lawyer-cn'];
      if (!lawyer) throw new Error('未返回律师包授权状态');
      set((state) => ({ snapshots: { ...state.snapshots, ...byPack }, snapshot: lawyer, mode: mode.mode, serviceConfigured: mode.serviceConfigured, loaded: true }));
      return lawyer;
    })();
    refreshInFlight = { key, promise };
    try { return await promise; }
    finally { if (refreshInFlight?.promise === promise) refreshInFlight = undefined; }
  },
  registerPackCodes: (codes) => { registerPackEntitlementCodes(codes); },
  authorizeRolePack: async (id: string) => {
    const response = await window.electron.entitlementAuthorizeRolePack(id);
    await get().refresh([packEntitlementCode(id)]);
    return { ok: response.ok, ...(response.error ? { error: response.error } : {}) };
  },
}));

export function packEntitledSync(id: string): boolean {
  const state = useEntitlementStore.getState();
  return state.loaded && Boolean(entitlementSnapshotForPack(state, id)?.active);
}

export function lawyerEnabledSync(): boolean {
  return packEntitledSync('lawyer-cn');
}
