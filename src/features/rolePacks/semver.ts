import { ROLE_PACK_API_VERSION } from './types';

interface SemanticVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: Array<string | number>;
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function parseRolePackSemver(value: unknown): SemanticVersion | null {
  if (typeof value !== 'string') return null;
  const match = SEMVER.exec(value);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4]?.split('.').map((part) => /^\d+$/.test(part) ? Number(part) : part) ?? [],
  };
}

export function compareRolePackVersions(left: string, right: string): number {
  const a = parseRolePackSemver(left);
  const b = parseRolePackSemver(right);
  if (!a || !b) throw new Error('角色包版本必须是有效 semver');
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }
  if (!a.prerelease.length || !b.prerelease.length) {
    if (a.prerelease.length === b.prerelease.length) return 0;
    return a.prerelease.length ? -1 : 1;
  }
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index += 1) {
    const x = a.prerelease[index];
    const y = b.prerelease[index];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** Same-major APIs are backwards compatible; 0.x treats minor as breaking. */
export function isRolePackApiCompatible(apiVersion: unknown, hostApiVersion = ROLE_PACK_API_VERSION): boolean {
  const pack = parseRolePackSemver(apiVersion);
  const host = parseRolePackSemver(hostApiVersion);
  if (!pack || !host || pack.major !== host.major) return false;
  if (pack.major === 0 && pack.minor !== host.minor) return false;
  return compareRolePackVersions(String(apiVersion), hostApiVersion) <= 0;
}

export function checkRolePackCompatibility(
  manifest: { version?: unknown; apiVersion?: unknown },
  hostApiVersion = ROLE_PACK_API_VERSION,
): { compatible: boolean; reason?: string } {
  if (!parseRolePackSemver(manifest.version)) return { compatible: false, reason: `无效角色包 semver：${String(manifest.version)}` };
  if (!parseRolePackSemver(manifest.apiVersion)) return { compatible: false, reason: `无效角色包 apiVersion：${String(manifest.apiVersion)}` };
  if (!isRolePackApiCompatible(manifest.apiVersion, hostApiVersion)) {
    return { compatible: false, reason: `角色包 API ${String(manifest.apiVersion)} 与宿主 API ${hostApiVersion} 不兼容` };
  }
  return { compatible: true };
}
