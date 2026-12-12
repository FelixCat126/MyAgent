import type { RolePackManifest } from '../rolePacks/types';

export interface LegalPackBundle {
  schemaVersion: 1;
  packId: 'lawyer-cn';
  version: string;
  apiVersion: string;
  manifest: RolePackManifest;
  resources: Array<{ path: string; sha256: string; contentBase64: string }>;
  signature: { algorithm: 'Ed25519'; keyId: string; value: string };
}

export interface LegalPackUpdateResult {
  ok: boolean;
  version?: string;
  updated: boolean;
  message: string;
}
