export interface PackFileDescriptor {
  path: string;
  size: number;
  sha256: string;
}

export interface PackCapabilityRequirement {
  id: string;
  apiVersion: string;
  permission: 'files.read' | 'files.write' | 'documents.write' | 'network.read' | 'tools.invoke';
}

export interface PackExecutionStep {
  id: string;
  title: string;
  kind: 'capability' | 'engine' | 'review';
  capabilityId?: string;
  operation?: 'run' | 'revise' | 'review' | 'deliver';
  input: { kind: 'reference'; source: 'input' | 'engine'; path: string } | { kind: 'step'; stepId: string; path: string };
  outputKey: string;
  requiresReview?: boolean;
}

export interface PackExecutionDeclaration {
  id: string;
  operation: 'run' | 'revise' | 'review' | 'deliver';
  purpose: 'preflight' | 'business' | 'delivery';
  deliveryScope?: 'ordinary' | 'sensitive';
  steps: PackExecutionStep[];
}

export interface PackWorkspaceDeclaration {
  schemaVersion: 1;
  views: Array<{
    id: string;
    label: string;
    description?: string;
    controls: Array<Record<string, unknown>>;
  }>;
  actions: Array<{
    id: string;
    label: string;
    operation: 'run' | 'revise' | 'review' | 'deliver';
    executionId?: string;
    viewId: string;
    requiresConfirmation?: boolean;
  }>;
}

export interface ProfessionalPackBundleManifest {
  schemaVersion: 1;
  packId: string;
  version: string;
  releaseId: string;
  publisherId: string;
  minHostVersion: string;
  hostApiVersion: string;
  rolePack: Record<string, unknown>;
  runtime: {
    kind: 'quickjs';
    apiVersion: string;
    entry: string;
    memoryBytes: number;
    timeoutMs: number;
    maxOutputBytes: number;
  };
  workspace: PackWorkspaceDeclaration;
  executions: PackExecutionDeclaration[];
  capabilities: PackCapabilityRequirement[];
  files: PackFileDescriptor[];
}
