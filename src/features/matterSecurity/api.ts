import type { MatterSecurityAPI } from './types';

/** Resolved lazily so tests and embedders can inject an API without a preload global. */
export function defaultMatterSecurityApi(): MatterSecurityAPI {
  const electron = window.electron as unknown as Partial<MatterSecurityAPI> | undefined;
  const invoke = <K extends keyof MatterSecurityAPI>(name: K): MatterSecurityAPI[K] => {
    const method = electron?.[name];
    if (typeof method !== 'function') throw new Error('案件安全桥接尚未接入 preload');
    return method.bind(electron) as MatterSecurityAPI[K];
  };
  return {
    matterSecurityGetStatus: (matterId) => invoke('matterSecurityGetStatus')(matterId),
    matterSecurityGetContents: (matterId) => invoke('matterSecurityGetContents')(matterId),
    matterSecuritySetProtection: (input) => invoke('matterSecuritySetProtection')(input),
    matterSecurityRemoveProtection: (input) => invoke('matterSecurityRemoveProtection')(input),
    matterSecurityLock: (matterId) => invoke('matterSecurityLock')(matterId),
    matterSecurityUnlock: (input) => invoke('matterSecurityUnlock')(input),
    matterSecurityExport: (input) => invoke('matterSecurityExport')(input),
    matterSecurityPreviewImport: (input) => invoke('matterSecurityPreviewImport')(input),
    matterSecurityMergeImport: (input) => invoke('matterSecurityMergeImport')(input),
  };
}

export const MATTER_SECURITY_CHANGED_EVENT = 'myagent:matter-security-changed';

export function announceMatterSecurityChange(matterId: string): void {
  window.dispatchEvent(new CustomEvent(MATTER_SECURITY_CHANGED_EVENT, { detail: { matterId } }));
}
