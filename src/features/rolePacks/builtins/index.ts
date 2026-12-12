import type { RolePackManifest } from '../types';

/** Base application ships without legacy researcher/code-reviewer roles; only official professional packs are mounted. */
export const BUILTIN_ROLE_PACKS: readonly RolePackManifest[] = [];

export function builtinRolePackManifests(): RolePackManifest[] {
  return BUILTIN_ROLE_PACKS.map((manifest) => JSON.parse(JSON.stringify(manifest)) as RolePackManifest);
}

export { RESEARCHER_ROLE_PACK, RESEARCHER_MANIFEST } from './researcher';
export { CODE_REVIEWER_ROLE_PACK, CODE_REVIEWER_MANIFEST } from './codeReviewer';
