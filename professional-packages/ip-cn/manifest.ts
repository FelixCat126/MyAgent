import type { PackFileDescriptor, ProfessionalPackBundleManifest } from './pack-contract';
import { IP_CN_CAPABILITY_REQUIREMENTS, IP_CN_EXECUTIONS } from './executions';
import { IP_CN_ROLE_PACK } from './role-pack';
import { IP_CN_WORKSPACE } from './workspace';

/** The build script supplies descriptors of actual bytes; no placeholder digest is shipped. */
export function createIpCnManifest(files: PackFileDescriptor[]): ProfessionalPackBundleManifest {
  return {
    schemaVersion: 1,
    packId: 'ip-cn',
    version: '2.0.0',
    releaseId: 'ip-cn-2.0.0-source',
    publisherId: 'myagent-official',
    minHostVersion: '1.4.0',
    hostApiVersion: '1.0.0',
    rolePack: IP_CN_ROLE_PACK,
    runtime: {
      kind: 'quickjs',
      apiVersion: '1.0.0',
      entry: 'runtime/engine.js',
      memoryBytes: 64 * 1024 * 1024,
      timeoutMs: 10_000,
      maxOutputBytes: 8 * 1024 * 1024,
    },
    workspace: IP_CN_WORKSPACE,
    executions: IP_CN_EXECUTIONS,
    capabilities: IP_CN_CAPABILITY_REQUIREMENTS,
    files,
  };
}
