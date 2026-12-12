import { RUNBOOK_PLUGIN_API_VERSION, type RunbookPluginManifest } from './types';

export interface SemanticVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: Array<string | number>;
  build: string[];
}

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

export function parseSemver(value: string): SemanticVersion | null {
  const match = SEMVER.exec(value);
  if (!match) return null;
  return {
    major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.').map((part) => /^\d+$/.test(part) ? Number(part) : part) : [],
    build: match[5] ? match[5].split('.') : [],
  };
}

export function compareSemver(left: string, right: string): number {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (!a || !b) throw new Error('无效 semver');
  for (const key of ['major', 'minor', 'patch'] as const) if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  if (!a.prerelease.length || !b.prerelease.length) {
    if (a.prerelease.length === b.prerelease.length) return 0;
    return a.prerelease.length ? -1 : 1;
  }
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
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

/** API compatibility is backwards-compatible within a major; 0.x treats minor as breaking. */
export function isRunbookPluginApiCompatible(pluginApiVersion: string, hostApiVersion = RUNBOOK_PLUGIN_API_VERSION): boolean {
  const plugin = parseSemver(pluginApiVersion);
  const host = parseSemver(hostApiVersion);
  if (!plugin || !host || plugin.major !== host.major) return false;
  if (plugin.major === 0 && plugin.minor !== host.minor) return false;
  return compareSemver(pluginApiVersion, hostApiVersion) <= 0;
}

export function checkRunbookPluginCompatibility(
  manifest: Pick<RunbookPluginManifest, 'version' | 'apiVersion'>,
  hostApiVersion = RUNBOOK_PLUGIN_API_VERSION,
): { compatible: boolean; reason?: string } {
  if (!parseSemver(manifest.version)) return { compatible: false, reason: `插件版本不是有效 semver：${manifest.version}` };
  if (!parseSemver(manifest.apiVersion)) return { compatible: false, reason: `插件 apiVersion 不是有效 semver：${manifest.apiVersion}` };
  if (!isRunbookPluginApiCompatible(manifest.apiVersion, hostApiVersion)) {
    return { compatible: false, reason: `插件 API ${manifest.apiVersion} 与宿主 API ${hostApiVersion} 不兼容` };
  }
  return { compatible: true };
}
