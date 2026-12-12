import type { DocumentFormat } from '../../types/document';

export interface FileOperation {
  id: string;
  type: 'copy' | 'move' | 'convert';
  source: string;
  target: string;
  format?: Extract<DocumentFormat, 'md' | 'txt' | 'docx' | 'pdf'>;
  overwrite?: boolean;
}

export interface FileTransaction {
  id: string;
  root: string;
  operations: FileOperation[];
  createdAt: number;
  status: 'preview' | 'running' | 'completed' | 'failed' | 'undone';
  journal: Array<{
    operationId: string;
    status: 'pending' | 'completed' | 'failed' | 'undone';
    backupPath?: string;
    error?: string;
  }>;
}
