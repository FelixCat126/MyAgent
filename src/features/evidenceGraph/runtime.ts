import type { RuntimeSnapshot } from '../runtime/api';
import type { WebResearchReport } from '../research/types';
import { optionalMatterId } from './anchors';
import { webResearchReportToEvidenceBundle } from './normalize';
import type { EvidenceBundle } from './types';

function isResearchReport(value: unknown): value is WebResearchReport {
  if (!value || typeof value !== 'object') return false;
  const report = value as Partial<WebResearchReport>;
  return typeof report.goal === 'string' && Array.isArray(report.findings) && Array.isArray(report.sources);
}

/** Read-only runtime adapter. It never writes tasks or mutates the research panel. */
export function researchBundlesFromRuntime(snapshot: RuntimeSnapshot | null | undefined, fallbackMatterId?: string): EvidenceBundle[] {
  const bundles: EvidenceBundle[] = [];
  for (const task of snapshot?.tasks ?? []) {
    if (task.kind !== 'research' || task.status !== 'completed' || !isResearchReport(task.result)) continue;
    const checkpointMatter = task.checkpoint && typeof task.checkpoint.matterId === 'string' ? task.checkpoint.matterId : undefined;
    const matterId = optionalMatterId(task.projectId ?? checkpointMatter ?? fallbackMatterId);
    try {
      bundles.push(webResearchReportToEvidenceBundle(task.result, { bundleId: `research:${task.id}`, matterId }));
    } catch {
      // Malformed runtime results are not evidence and are deliberately excluded.
    }
  }
  return bundles;
}

export const runtimeResearchToEvidenceBundles = researchBundlesFromRuntime;
