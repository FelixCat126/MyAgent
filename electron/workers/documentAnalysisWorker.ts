import { parentPort, workerData } from 'node:worker_threads';
import { compareSemanticDocuments } from '../../src/features/semanticDiff/engine';
import { buildRedlineReport } from '../../src/features/redline/engine';
import type { SemanticDocument } from '../../src/features/semanticDiff/types';

interface AnalysisInput {
  kind: 'semantic-diff' | 'redline';
  left?: SemanticDocument;
  right?: SemanticDocument;
  documents?: SemanticDocument[];
}

function execute(input: AnalysisInput): unknown {
  if (input.kind === 'semantic-diff') {
    if (!input.left || !input.right) throw new Error('Worker 语义比较输入不完整');
    return compareSemanticDocuments(input.left, input.right);
  }
  if (input.kind === 'redline') {
    if (!Array.isArray(input.documents)) throw new Error('Worker 多版本输入不完整');
    return buildRedlineReport(input.documents);
  }
  throw new Error('未知文档分析任务');
}

try {
  const result = execute(workerData as AnalysisInput);
  parentPort?.postMessage({ ok: true, result });
} catch (error) {
  parentPort?.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
}
