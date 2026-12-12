import type { RolePackManifest } from '../types';

/** Base application ships without legacy built-in roles; all official professional packs are loaded from signed bundles. */
export const BUILTIN_ROLE_PACKS: readonly RolePackManifest[] = [];

export function builtinRolePackManifests(): RolePackManifest[] {
  return [];
}
