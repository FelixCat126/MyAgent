export type MatterKind = 'case' | 'project';
export type MatterStatus = 'active' | 'archived';
export type MatterMetadata = Record<string, unknown>;

/** A matter id is also the workspaceId used by sessions and runtime tasks. */
export interface Matter {
  id: string;
  title: string;
  kind: MatterKind;
  description: string;
  status: MatterStatus;
  createdAt: number;
  updatedAt: number;
  metadata?: MatterMetadata;
}

export interface MatterNote {
  id: string;
  matterId: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

export interface MatterTodo {
  id: string;
  matterId: string;
  text: string;
  done: boolean;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

export interface CreateMatterInput {
  title: string;
  kind?: MatterKind;
  description?: string;
  metadata?: MatterMetadata;
}

export type UpdateMatterInput = Partial<
  Pick<Matter, 'title' | 'kind' | 'description' | 'metadata'>
>;

export interface PersistedMatterState {
  matters: Matter[];
  notes: MatterNote[];
  todos: MatterTodo[];
  activeMatterId: string | null;
}
