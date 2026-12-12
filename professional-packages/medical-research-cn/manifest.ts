import type { PackFileDescriptor, ProfessionalPackBundleManifest } from './pack-contract';
import { MEDICAL_CAPABILITIES, MEDICAL_EXECUTIONS } from './executions';
import { MEDICAL_ROLE_PACK } from './role-pack';
import { MEDICAL_WORKSPACE } from './workspace';

export function createMedicalManifest(files: PackFileDescriptor[]): ProfessionalPackBundleManifest {
  return {
    schemaVersion: 1,
    packId: 'medical-research-cn',
    version: '2.0.0',
    releaseId: 'medical-research-cn-2.0.0-source',
    publisherId: 'myagent-official',
    minHostVersion: '1.4.0',
    hostApiVersion: '1.0.0',
    rolePack: MEDICAL_ROLE_PACK,
    runtime: {
      kind: 'quickjs',
      apiVersion: '1.0.0',
      entry: 'dist/engine.js',
      memoryBytes: 64 * 1024 * 1024,
      timeoutMs: 5_000,
      maxOutputBytes: 2 * 1024 * 1024,
    },
    workspace: MEDICAL_WORKSPACE,
    executions: MEDICAL_EXECUTIONS,
    capabilities: MEDICAL_CAPABILITIES,
    files,
  };
}
