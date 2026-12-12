import type { ModelConfig, TokenUsage } from '../../types';

export type TeamRole = 'investigator' | 'analyst' | 'critic' | 'reviewer' | 'editor';
export const TEAM_ROLES: TeamRole[] = ['investigator', 'analyst', 'critic', 'reviewer', 'editor'];

export interface TeamRoleResult {
  role: TeamRole;
  modelId: string;
  modelName: string;
  status: 'completed' | 'failed';
  content: string;
  error?: string;
  startedAt: number;
  completedAt: number;
  usage?: TokenUsage;
  estimatedCost?: number;
  currency?: string;
}

export interface TeamResult {
  goal: string;
  roles: TeamRoleResult[];
  finalContent: string;
  costByCurrency: Record<string, number>;
}

export interface TeamModelMap extends Partial<Record<TeamRole, ModelConfig>> {
  fallback?: ModelConfig;
}
