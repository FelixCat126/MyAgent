import type { PackUiAction, PackUiControl, PackWorkspaceDeclaration } from '../packs/types';
import type { ProfessionalPackDraftPayload, ProfessionalPackSourceSelection, ProfessionalPackWorkbookDiscoveryResult } from '../packs/api';

export type PackWorkspaceOperation = PackUiAction['operation'];
export type PackWorkspaceInput = Record<string, unknown>;
export type PackSourcePickerControl = Extract<PackUiControl, { kind: 'source-picker' }>;

export interface PackSourceChoiceResult {
  selection: unknown;
  sourceRecords?: unknown[];
}

export interface PackWorkspaceDraftRestore {
  key: string;
  viewId: string;
  mode: 'task' | 'view';
  input: PackWorkspaceInput;
  jsonDrafts: Record<string, string>;
  restored: boolean;
  reauthorize: boolean;
}

export interface DeclarativePackWorkspaceProps {
  declaration: PackWorkspaceDeclaration;
  active: boolean;
  initialInput?: PackWorkspaceInput;
  /** Host navigation only changes the visible view; it never executes an action. */
  requestedViewId?: string;
  running?: boolean;
  /** Shared with timeline navigation and the main-process parent guard. */
  operationUnavailableReason?: (operation: PackWorkspaceOperation) => string | undefined;
  result?: unknown;
  onAction: (operation: PackWorkspaceOperation, input: PackWorkspaceInput, actionId: string) => void | Promise<void>;
  /** The host owns all native/file-system picking. Undefined means the picker was canceled. */
  onChooseSources?: (control: PackSourcePickerControl, current: unknown, currentInput: PackWorkspaceInput) => unknown | Promise<unknown>;
  /** Signed read-only discovery; confirmation is a separate local draft edit. */
  onDiscoverWorkbooks?: (
    control: PackSourcePickerControl,
    files: ProfessionalPackSourceSelection['files'],
  ) => Promise<ProfessionalPackWorkbookDiscoveryResult>;
  /** Opening a delivered file is read-only and remains available for inactive packs. */
  onOpenArtifact?: (path: string) => void | Promise<void>;
  /** Raw shared form and JsonControl text, before action-specific execution cleanup. */
  draftRestore?: PackWorkspaceDraftRestore;
  /** Incremented after any edit in the current draft scope; blocks stale restore application. */
  draftEditVersion?: number;
  onDraftChange?: (payload: ProfessionalPackDraftPayload, options: { flush: boolean }) => void;
  onDraftClear?: () => void;
  onViewChange?: (viewId: string) => void;
}
