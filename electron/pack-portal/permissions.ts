import type { ProfessionalPackBundleManifest } from '../../src/features/packs/types';

export interface PackPermissionExpansion {
  expanded: boolean;
  permissions: string[];
  capabilities: string[];
  hosts: string[];
}

/** Additions require consent; removals and unchanged declarations do not. */
export function packPermissionExpansion(
  current: ProfessionalPackBundleManifest,
  candidate: ProfessionalPackBundleManifest,
): PackPermissionExpansion {
  const previousPermissions = new Set(current.rolePack.permissions);
  const permissions = candidate.rolePack.permissions.filter((permission) => !previousPermissions.has(permission));
  const previousCapabilities = new Map(current.capabilities.map((capability) => [capability.id, capability]));
  const capabilities: string[] = [];
  const hosts: string[] = [];
  for (const capability of candidate.capabilities) {
    const previous = previousCapabilities.get(capability.id);
    if (!previous) {
      capabilities.push(capability.id);
    } else if (previous.permission !== capability.permission || previous.apiVersion !== capability.apiVersion) {
      // A permission change on an existing capability changes its effective authority too.
      capabilities.push(capability.id);
      if (!permissions.includes(capability.permission)) permissions.push(capability.permission);
    }
    const previousHosts = new Set(previous?.hosts ?? []);
    for (const host of capability.hosts ?? []) {
      if (!previousHosts.has(host)) hosts.push(`${capability.id}:${host}`);
    }
  }
  return {
    expanded: Boolean(permissions.length || capabilities.length || hosts.length),
    permissions: [...new Set(permissions)],
    capabilities: [...new Set(capabilities)],
    hosts: [...new Set(hosts)],
  };
}
