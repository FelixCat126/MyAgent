import type { RolePackManifest, RolePackPermission } from './types';

export interface RolePackAuthorizationRequest {
  /** Permissions explicitly granted by the user for this installed version. */
  grantedPermissions?: readonly RolePackPermission[];
  /** Host permissions needed by an operation. Omitting this does not grant anything. */
  requestedPermissions?: readonly RolePackPermission[];
}

export type RolePackAuthorization =
  | { allowed: true; deniedPermissions: [] }
  | {
      allowed: false;
      code: 'ROLE_PACK_PERMISSION_DENIED' | 'ROLE_PACK_PERMISSION_UNDECLARED';
      deniedPermissions: RolePackPermission[];
      message: string;
    };

/**
 * Deny-by-default authorization. A manifest declaration only makes a permission
 * eligible for an explicit grant; it never grants access by itself.
 */
export function authorizeRolePack(
  manifest: Pick<RolePackManifest, 'permissions'>,
  request: RolePackAuthorizationRequest = {},
): RolePackAuthorization {
  const declared = new Set(manifest.permissions);
  const granted = new Set(request.grantedPermissions ?? []);
  const undeclaredGrants = [...granted].filter((permission) => !declared.has(permission));
  if (undeclaredGrants.length) {
    return {
      allowed: false,
      code: 'ROLE_PACK_PERMISSION_UNDECLARED',
      deniedPermissions: undeclaredGrants,
      message: `授权包含角色包未声明权限：${undeclaredGrants.join(', ')}`,
    };
  }
  const requested = [...new Set(request.requestedPermissions ?? [])];
  const undeclared = requested.filter((permission) => !declared.has(permission));
  if (undeclared.length) {
    return {
      allowed: false,
      code: 'ROLE_PACK_PERMISSION_UNDECLARED',
      deniedPermissions: undeclared,
      message: `角色包未声明所需权限：${undeclared.join(', ')}`,
    };
  }
  const denied = requested.filter((permission) => !granted.has(permission));
  if (denied.length) {
    return {
      allowed: false,
      code: 'ROLE_PACK_PERMISSION_DENIED',
      deniedPermissions: denied,
      message: `权限默认拒绝，需用户显式授权：${denied.join(', ')}`,
    };
  }
  return { allowed: true, deniedPermissions: [] };
}

export function grantedRolePackPermissions(
  manifest: Pick<RolePackManifest, 'permissions'>,
  grantedPermissions: readonly RolePackPermission[] = [],
): RolePackPermission[] {
  const declared = new Set(manifest.permissions);
  return [...new Set(grantedPermissions)].filter((permission) => declared.has(permission));
}
