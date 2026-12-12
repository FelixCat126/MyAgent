export type MemoryKind = 'preference' | 'project' | 'instruction' | 'fact';
export type MemorySource = 'user-explicit' | 'model-inferred';

export interface MemoryCard {
  id: string;
  kind: MemoryKind;
  content: string;
  source: MemorySource;
  createdAt: number;
  expiresAt?: number;
  sensitive: boolean;
  enabled: boolean;
}

export interface MemoryContextItem extends MemoryCard {
  text: string;
}
