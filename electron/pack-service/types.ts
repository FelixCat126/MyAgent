import type {
  PackCatalogResponse,
  PackExecutionDeclaration,
  PackInstallState,
  ProfessionalPackBundleManifest,
  ProfessionalPackOrigin,
} from '../../src/features/packs/types';
import type { PackReleaseRequest } from '../../src/features/packs/api';
import type { JsonObject, RuntimeTask } from '../../src/features/runtime/api';
import type { PackCapabilityBroker, PackExecutionLedger, PackQuickJSExecutor } from '../pack-execution';
import type { CapabilityGrantStore } from '../pack-host';
import type { LoadedProfessionalPack } from '../packs/repository';

export type ProfessionalPackOperation = PackExecutionDeclaration['operation'];

export interface ProfessionalPackRunRequest {
  requestId: string;
  packId: string;
  executionId: string;
  operation: ProfessionalPackOperation;
  input: unknown;
  /** Only these explicit grant IDs may authorize capability steps in this task. */
  grantIds?: string[];
  workspaceId?: string;
  parentTaskId?: string;
  expectedOrigin?: ProfessionalPackOrigin;
  /** A signed rolePack workflow, when the caller uses a workflow launcher. */
  workflowId?: string;
  /** A signed workspace action, when the caller uses the declarative portal. */
  actionId?: string;
}

export interface ProfessionalPackReviewRequest {
  taskId: string;
  reviewId: string;
  stepId?: string;
  fingerprint?: string;
  reason?: string;
  decision?: 'approve' | 'reject';
  reviewer?: string;
  subjectId?: string;
  subjectRevision?: number;
}

export interface ProfessionalPackTaskLedger extends PackExecutionLedger {
  state: { tasks: RuntimeTask[] };
  create(input: {
    title: string;
    kind: 'professional-pack';
    prompt?: string;
    workspaceId?: string;
    parentTaskId?: string;
    origin?: ProfessionalPackOrigin;
    sensitive?: boolean;
    checkpoint?: JsonObject;
    idempotencyKey?: string;
  }): Promise<RuntimeTask>;
}

export interface ProfessionalPackRepositoryReader {
  readActive(packId: string): Promise<LoadedProfessionalPack | undefined>;
  readUsableActive(packId: string): Promise<LoadedProfessionalPack | undefined>;
  readInstalledRelease(origin: ProfessionalPackOrigin): Promise<LoadedProfessionalPack | undefined>;
}

export type CheckProfessionalPackEntitlement = (packId: string) => Promise<void>;

export interface ProfessionalPackTaskServiceOptions {
  ledger: ProfessionalPackTaskLedger;
  repository: ProfessionalPackRepositoryReader;
  checkEntitlement: CheckProfessionalPackEntitlement;
  capabilityBroker: PackCapabilityBroker;
  /** Required when requests use grantIds; checked again for every capability invocation. */
  capabilityGrants?: CapabilityGrantStore;
  /** Installs only host-scoped output/network grants; never adds user-selected source grants. */
  prepareHostGrants?: (origin: ProfessionalPackOrigin) => Promise<void>;
  /** Defaults to the real isolated QuickJS worker. Tests may inject only this boundary. */
  quickJSExecutor?: PackQuickJSExecutor;
  createReviewId?: () => string;
}

export interface VerifiedProfessionalPackExecution {
  release: LoadedProfessionalPack;
  manifest: ProfessionalPackBundleManifest;
  declaration: PackExecutionDeclaration;
  origin: ProfessionalPackOrigin;
  code: string;
}

export interface ProfessionalPackDownloadedBundle {
  envelope: unknown;
  archive: Uint8Array;
}

/** The portal owns authenticated catalog/download transport. No method is retried by this service. */
export interface ProfessionalPackPortalManager {
  catalog(): Promise<PackCatalogResponse>;
  /** A manager may own the complete download+install transaction instead of returning a bundle. */
  download?(input: PackReleaseRequest): Promise<ProfessionalPackDownloadedBundle>;
  install?(packId: string, releaseId?: string): Promise<PackInstallState>;
  update?(packId: string, releaseId?: string): Promise<PackInstallState>;
  approveExpandedUpdate?(packId: string, releaseId?: string): Promise<PackInstallState>;
}

export interface ProfessionalPackRepositoryCatalog extends ProfessionalPackRepositoryReader {
  /** Verified manifest projection for read-only history; does not authorize execution. */
  readInstalledReleaseForDisplay(origin: ProfessionalPackOrigin): Promise<LoadedProfessionalPack | undefined>;
  install(envelope: unknown, archive: Uint8Array, options?: {
    activate?: boolean;
    ignorePin?: boolean;
    allowDowngrade?: boolean;
  }): Promise<PackInstallState>;
  listStates(): Promise<PackInstallState[]>;
  rollback(packId: string, version: string, releaseDigest?: string): Promise<PackInstallState>;
  setPinned(packId: string, pinned?: boolean): Promise<PackInstallState>;
}

export interface ProfessionalPackTaskRegistration {
  registerExecutor(
    kind: 'professional-pack',
    executor: (task: RuntimeTask) => Promise<void>,
  ): void;
  registerCanceller(kind: 'professional-pack', canceller: (task: RuntimeTask) => void): void;
  notifyChanged?(): void;
}

export type { PackReleaseRequest };
