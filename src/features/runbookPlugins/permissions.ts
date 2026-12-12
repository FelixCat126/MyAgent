import {
  RUNBOOK_PLUGIN_CAPABILITIES,
  type RunbookPluginCapability,
  type RunbookPluginCapabilityRequest,
  type RunbookPluginManifest,
  type RunbookPluginPermissionOptions,
} from './types';

export interface NormalizedRunbookPluginPermissions {
  network: boolean;
  writeFile: boolean;
  paidModel: boolean;
  sideEffects: boolean;
  sideEffectNames: string[];
}

function sideEffectNames(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).map((item) => item.trim()) : [];
}

export function runbookPluginPermissions(manifest: RunbookPluginManifest): NormalizedRunbookPluginPermissions {
  const declared = new Set<RunbookPluginCapability>();
  if (Array.isArray(manifest.permissions)) {
    for (const permission of manifest.permissions) if (RUNBOOK_PLUGIN_CAPABILITIES.includes(permission)) declared.add(permission);
  } else if (manifest.permissions && typeof manifest.permissions === 'object') {
    const options = manifest.permissions as RunbookPluginPermissionOptions;
    for (const capability of RUNBOOK_PLUGIN_CAPABILITIES) {
      const value = options[capability];
      if (value === true || (capability === 'sideEffects' && sideEffectNames(value).length > 0)) declared.add(capability);
    }
  }
  for (const capability of ['network', 'writeFile', 'paidModel'] as const) if (manifest[capability] === true) declared.add(capability);
  if (manifest.sideEffects === true || sideEffectNames(manifest.sideEffects).length) declared.add('sideEffects');
  const names = [
    ...sideEffectNames(manifest.sideEffects),
    ...(!Array.isArray(manifest.permissions) && manifest.permissions ? sideEffectNames((manifest.permissions as RunbookPluginPermissionOptions).sideEffects) : []),
  ];
  return {
    network: declared.has('network'),
    writeFile: declared.has('writeFile'),
    paidModel: declared.has('paidModel'),
    sideEffects: declared.has('sideEffects'),
    sideEffectNames: [...new Set(names)],
  };
}

export interface RunbookPluginAuthorizationRequest {
  approved?: boolean;
  capabilities?: RunbookPluginCapabilityRequest;
}

export type RunbookPluginAuthorization =
  | { allowed: true; approvalRequired: false }
  | { allowed: false; approvalRequired: boolean; code: 'PLUGIN_PERMISSION_DENIED' | 'APPROVAL_REQUIRED'; message: string };

/** Authorization is deny-by-default. Tests use the pure sandbox and never grant host capabilities. */
export function authorizeRunbookPluginExecution(
  manifest: RunbookPluginManifest,
  request: RunbookPluginAuthorizationRequest = {},
): RunbookPluginAuthorization {
  const declared = runbookPluginPermissions(manifest);
  for (const capability of RUNBOOK_PLUGIN_CAPABILITIES) {
    if (request.capabilities?.[capability] && !declared[capability]) {
      return { allowed: false, approvalRequired: false, code: 'PLUGIN_PERMISSION_DENIED', message: `插件未声明 ${capability} 权限` };
    }
  }
  if ((declared.writeFile || declared.sideEffects) && request.approved !== true) {
    return { allowed: false, approvalRequired: true, code: 'APPROVAL_REQUIRED', message: '插件声明了写入或副作用能力，默认需要人工批准后执行' };
  }
  return { allowed: true, approvalRequired: false };
}
