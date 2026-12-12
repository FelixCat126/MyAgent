import { describe, expect, it } from 'vitest';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import { synthesizeMatter } from '../legalIntake/matterSynthesis';
import { fillElementPleading } from '../legalPleading/fillPleading';
import type { LegalIntakeResult } from '../legalIntake/types';
import type { RuntimeTask } from '../runtime/api';
import { buildMatterHomeSummary, latestLegalIntake, legalHomeReviewEntries } from './homeSelectors';
import type { Matter } from './types';

function result(revision = 1): LegalIntakeResult {
  const matter = synthesizeMatter(legalIntakeDemoDocuments());
  return { matter, pleading: fillElementPleading(matter), artifacts: [], summary: '', revision, lineageId: 'root', sourceFingerprint: `source-v${revision}` };
}

function task(id: string, revision: number, patch: Partial<RuntimeTask> = {}): RuntimeTask {
  return { id, kind: revision === 1 ? 'legal-intake' : 'legal-intake-revision', title: id, status: 'completed', workspaceId: 'matter-1', steps: [], createdAt: revision, updatedAt: revision, result: result(revision), ...patch };
}

const matter: Matter = { id: 'matter-1', title: '案件', kind: 'case', description: '', status: 'active', createdAt: 1, updatedAt: 1 };

describe('matter home selectors', () => {
  it('selects the newest linked revision and derives current/stale delivery state', () => {
    const older = task('v1', 1);
    const newer = task('v2', 2, { parentTaskId: 'v1' });
    expect(latestLegalIntake([older, newer])?.id).toBe('v2');
    const current = buildMatterHomeSummary({ matter, sessions: [], tasks: [older, newer], todos: [] });
    expect(current.legalResult?.revision).toBe(2);
    expect(current.deliveryFreshness).toBe('none');
    newer.result = { ...result(2), deliveries: [{ generationId: 'g1', sourceTaskId: 'v2', lineageId: 'root', revision: 2, createdAt: 1, sourceFingerprint: 'source-v2', directory: '/tmp/g1', manifestPath: '/tmp/g1/manifest.json', archive: { name: '包.zip', path: '/tmp/g1.zip', type: 'application/zip', size: 1 }, artifactCount: 3 }] };
    expect(buildMatterHomeSummary({ matter, sessions: [], tasks: [older, newer], todos: [] }).deliveryFreshness).toBe('current');
    newer.result = { ...result(2), deliveries: [{ generationId: 'g1', sourceTaskId: 'v1', lineageId: 'root', revision: 1, createdAt: 1, sourceFingerprint: 'source-v1', directory: '/tmp/g1', manifestPath: '/tmp/g1/manifest.json', archive: { name: '包.zip', path: '/tmp/g1.zip', type: 'application/zip', size: 1 }, artifactCount: 3 }] };
    expect(buildMatterHomeSummary({ matter, sessions: [], tasks: [older, newer], todos: [] }).deliveryFreshness).toBe('stale');
  });

  it('removes only decided legal review entries and keeps old results compatible', () => {
    const value = result();
    const before = legalHomeReviewEntries(value).length;
    const first = legalHomeReviewEntries(value)[0];
    value.reviewDecisions = [{ itemId: first.id, decision: 'reviewed', reason: '已核对', decidedAt: 1 }];
    expect(legalHomeReviewEntries(value)).toHaveLength(before - 1);
    expect(legalHomeReviewEntries({ ...value, reviewDecisions: undefined })).toHaveLength(before);
  });

  it('only treats hearing work and delivery from the current revision as current', () => {
    const intake = task('v2', 2);
    const hearing: RuntimeTask = { id: 'hearing-v2', kind: 'legal-hearing', title: '开庭准备', status: 'completed', workspaceId: 'matter-1', parentTaskId: 'v2', steps: [], createdAt: 3, updatedAt: 3, result: { sourceTaskId: 'v2', sourceFingerprint: 'source-v2', files: [{ name: '开庭策略.docx', path: '/tmp/开庭策略.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 1 }] } };
    const staleHearing = { ...hearing, id: 'hearing-v1', parentTaskId: 'other', result: { sourceTaskId: 'other', sourceFingerprint: 'source-v1', files: [] } };
    const summary = buildMatterHomeSummary({ matter, sessions: [], tasks: [intake, hearing, staleHearing], todos: [] });
    expect(summary.hearingTask?.id).toBe('hearing-v2');
    expect(summary.hearingFiles).toHaveLength(1);
    expect(summary.deliveryFreshness).toBe('none');
    intake.result = { ...result(2), deliveries: [{ generationId: 'g1', sourceTaskId: 'v2', lineageId: 'root', revision: 2, createdAt: 1, sourceFingerprint: 'source-v2', directory: '/tmp/g1', manifestPath: '/tmp/g1/manifest.json', archive: { name: '包.zip', path: '/tmp/g1.zip', type: 'application/zip', size: 1 }, artifactCount: 1 }] };
    expect(buildMatterHomeSummary({ matter, sessions: [], tasks: [intake, hearing], todos: [] }).deliveryFreshness).toBe('stale');
    intake.result = { ...result(2), deliveries: [{ generationId: 'g2', sourceTaskId: 'v2', lineageId: 'root', revision: 2, createdAt: 2, sourceFingerprint: 'source-v2', hearingTaskId: 'hearing-v2', directory: '/tmp/g2', manifestPath: '/tmp/g2/manifest.json', archive: { name: '包.zip', path: '/tmp/g2.zip', type: 'application/zip', size: 1 }, artifactCount: 2 }] };
    expect(buildMatterHomeSummary({ matter, sessions: [], tasks: [intake, hearing], todos: [] }).deliveryFreshness).toBe('current');
  });
});
