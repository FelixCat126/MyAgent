import type {
  PackCapabilityCall,
  PackCapabilityGrant,
  ProfessionalPackOrigin,
} from '../../src/features/packs/types';
import type { RolePackPermission } from '../../src/features/rolePacks/types';

export type CapabilityAccessRequest =
  | { kind: 'none' }
  | { kind: 'file.read'; path: string }
  | { kind: 'file.write'; path: string }
  | { kind: 'network'; url: string };

export type ResolvedCapabilityAccess =
  | { kind: 'none' }
  | { kind: 'file.read'; path: string }
  | { kind: 'file.write'; path: string; outputRoot: string }
  | { kind: 'network'; url: string; host: string };

export interface CapabilityExecutionContext {
  /** Set by the broker from its trusted context, never from capability input. */
  readonly origin: Readonly<ProfessionalPackOrigin>;
  readonly grant: Readonly<PackCapabilityGrant>;
  readonly access: Readonly<ResolvedCapabilityAccess>;
}

export interface HostCapabilityDefinition<Input = unknown, Output = unknown> {
  capabilityId: string;
  apiVersion: string;
  permission: RolePackPermission;
  validateInput(input: unknown): Input;
  resolveAccess?(input: Input): CapabilityAccessRequest | Promise<CapabilityAccessRequest>;
  execute(input: Input, context: CapabilityExecutionContext): Output | Promise<Output>;
}

export interface RegisteredHostCapability {
  readonly capabilityId: string;
  readonly apiVersion: string;
  readonly permission: RolePackPermission;
  readonly validateInput: (input: unknown) => unknown;
  readonly resolveAccess?: (input: unknown) => CapabilityAccessRequest | Promise<CapabilityAccessRequest>;
  readonly execute: (input: unknown, context: CapabilityExecutionContext) => unknown | Promise<unknown>;
}

export interface ActivePackRelease {
  /** Read from the verified active installation on every invocation. */
  releaseDigest: string;
  declaredPermissions: readonly RolePackPermission[];
  grantedPermissions: readonly RolePackPermission[];
}

export type ReleaseReader = (origin: ProfessionalPackOrigin) => Promise<ActivePackRelease | undefined>;

export interface CapabilityGrantStore {
  findGrant(
    packId: string,
    releaseDigest: string,
    capabilityId: string,
  ): Promise<PackCapabilityGrant | undefined>;
  list(): Promise<PackCapabilityGrant[]>;
}

export type CapabilityAuditStatus = 'succeeded' | 'denied' | 'failed';

/** Deliberately contains no input, output, paths, URLs, document text, or error messages. */
export interface CapabilityAuditEntry {
  capabilityId: string;
  releaseDigest: string;
  status: CapabilityAuditStatus;
}

export interface PackCapabilityClient {
  invoke<Output = unknown>(call: PackCapabilityCall): Promise<Output>;
}
