import type {
  PackCapabilityCall,
  PackEngineOutput,
  PackExecutionDeclaration,
  PackExecutionStep,
  ProfessionalPackBundleManifest,
  ProfessionalPackOrigin,
} from '../../src/features/packs/types';
import type { JsonObject, RuntimeStep, RuntimeTask } from '../../src/features/runtime/api';
import type { ExecutePackEngineRequest } from '../pack-runtime/index';

export const PACK_EXECUTION_CHECKPOINT_SCHEMA_VERSION = 1 as const;
export const PACK_EXECUTION_RESULT_SCHEMA_VERSION = 1 as const;

/** Every value is JSON. Engine checkpoint/warnings remain addressable through checkpoint paths. */
export interface PackStepOutput {
  output: unknown;
  checkpoint?: unknown;
  warnings?: string[];
}

export interface PackPendingReview {
  reviewId: string;
  stepId: string;
  fingerprint: string;
  /** Proposed output is not completed or externally visible as a result until host confirmation. */
  stepOutput: PackStepOutput;
}

export interface PackExecutionCheckpoint {
  schemaVersion: typeof PACK_EXECUTION_CHECKPOINT_SCHEMA_VERSION;
  executionId: string;
  origin: ProfessionalPackOrigin;
  stepOutputs: Record<string, PackStepOutput>;
  completedStepIds: string[];
  pendingReview: PackPendingReview | null;
  /** Immutable pure-engine state inherited from the parent task, before this task's own steps. */
  initialEngineCheckpoint?: unknown;
  /** Read-only verified host outputs inherited from the parent task; never count as current completed steps. */
  inheritedStepOutputs?: Readonly<Record<string, PackStepOutput>>;
  /** Durable terminal gate: a rejected delivery must never resume into later capabilities. */
  terminalDeliveryRejection?: { reviewId: string; stepId: string };
}

export interface PackReviewConfirmation {
  reviewId: string;
  stepId: string;
  fingerprint: string;
  decision?: 'approve' | 'reject';
  reason?: string;
  reviewer?: string;
  subjectId?: string;
  subjectRevision?: number;
}

export interface PackExecutionResult {
  schemaVersion: typeof PACK_EXECUTION_RESULT_SCHEMA_VERSION;
  executionId: string;
  origin: ProfessionalPackOrigin;
  outputs: Record<string, unknown>;
}

/** The ledger subset used by the executor; TaskLedger satisfies this interface structurally. */
export interface PackExecutionLedger {
  task(id: string): RuntimeTask;
  start(id: string, retry?: boolean): Promise<RuntimeTask>;
  step(input: {
    taskId: string;
    key: string;
    title: string;
    status: RuntimeStep['status'];
    result?: unknown;
    error?: string;
  }): Promise<RuntimeTask>;
  checkpoint(id: string, checkpoint: JsonObject): Promise<RuntimeTask>;
  awaitAction(id: string): Promise<RuntimeTask>;
  finish(id: string, result?: unknown, error?: string): Promise<RuntimeTask>;
  /** Reconciles a persisted terminal rejection after a process interruption without rerunning work. */
  failRecovered(id: string, error: string): Promise<RuntimeTask>;
  cancel(id: string): Promise<RuntimeTask>;
}

export type PackQuickJSExecutor = (request: ExecutePackEngineRequest) => Promise<PackEngineOutput>;

export interface PackCapabilityInvocation {
  origin: ProfessionalPackOrigin;
  executionId: string;
  declarationId: string;
  stepId: string;
  operation: NonNullable<PackExecutionStep['operation']>;
  /** Trusted semantics copied from the signed execution declaration, never from capability input. */
  executionPurpose?: PackExecutionDeclaration['purpose'];
  deliveryScope?: PackExecutionDeclaration['deliveryScope'];
  call: PackCapabilityCall;
  /** Read-only prior outputs let generic host adapters assemble artifacts without executing expressions. */
  stepOutputs: Readonly<Record<string, PackStepOutput>>;
  /** Host-owned latest pure engine state, shared by reference semantics rather than duplicated per step. */
  engineCheckpoint?: unknown;
  /** Stable across retries and process recovery. Brokers must deduplicate side effects with this key. */
  idempotencyKey: string;
  /** Host-resolved grant IDs for this capability; never supplied by pack code. */
  grantIds?: readonly string[];
  /** Host-resolved source.read grant IDs retained for frozen-source verification in later capabilities. */
  sourceGrantIds?: readonly string[];
  signal: AbortSignal;
}

export interface PackCapabilityBroker {
  execute(invocation: PackCapabilityInvocation): Promise<unknown>;
}

export interface PackExecutionHost {
  ledger: PackExecutionLedger;
  quickJSExecutor: PackQuickJSExecutor;
  capabilityBroker: PackCapabilityBroker;
  /** Injectable for deterministic tests and host-controlled review IDs. */
  createReviewId?: () => string;
}

export interface ExecutePackDeclarationRequest {
  task: RuntimeTask;
  manifest: ProfessionalPackBundleManifest;
  declaration: PackExecutionDeclaration;
  /** Verified source text supplied by the host. This executor never resolves or reads manifest.runtime.entry. */
  code: string;
  input: unknown;
  confirmation?: PackReviewConfirmation;
  signal?: AbortSignal;
}

export type PackExecutionErrorCode =
  | 'INVALID_DECLARATION'
  | 'INVALID_ORIGIN'
  | 'INVALID_CHECKPOINT'
  | 'INVALID_EXPRESSION'
  | 'INVALID_CAPABILITY'
  | 'REVIEW_CONFIRMATION_INVALID'
  | 'CANCELLED'
  | 'STEP_FAILED';

export class PackExecutionError extends Error {
  readonly code: PackExecutionErrorCode;
  readonly cause?: unknown;

  constructor(code: PackExecutionErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'PackExecutionError';
    this.code = code;
    this.cause = cause;
  }
}

export function isPackExecutionError(error: unknown): error is PackExecutionError {
  return error instanceof PackExecutionError;
}
