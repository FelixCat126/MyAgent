import { describe, expect, it } from 'vitest';
import type { RuntimeTask } from '../runtime/api';
import { projectProfessionalPackTask } from './taskProjection';

const task = (patch: Partial<RuntimeTask> = {}): RuntimeTask => ({
  id: 'task-1',
  title: '职业任务',
  kind: 'professional-pack',
  status: 'running',
  steps: [],
  createdAt: 1,
  updatedAt: 2,
  ...patch,
});

const HASH = 'a'.repeat(64);
const classification = {
  mode: 'draft',
  testDraft: true,
  readyForFinalDelivery: false,
  ruleBasis: { kind: 'legacy-unclassified', reason: 'Explicit host test classification.' },
} as const;
const publishedArtifact = {
  kind: 'document',
  name: 'formal.docx',
  path: '/managed/generation-one/formal.docx',
  type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  size: 3,
  sha256: HASH,
} as const;
const hostReceipt = () => ({
  published: true,
  externalSubmission: false,
  generationId: 'generation-one',
  directory: '/managed/generation-one',
  classification,
  mode: classification.mode,
  testDraft: classification.testDraft,
  readyForFinalDelivery: classification.readyForFinalDelivery,
  ruleBasis: classification.ruleBasis,
  artifacts: [{ ...publishedArtifact }],
});

describe('professional pack task projection', () => {
  it('uses real runtime status, current step and error without exposing the raw result', () => {
    const value = task({
      status: 'failed',
      error: '执行失败',
      result: { secret: 'must-not-enter-chat', artifacts: [{ path: '/tmp/not-delivered.docx', size: 1 }] },
      steps: [
        { key: 'read', title: '读取材料', status: 'completed', updatedAt: 2 },
        { key: 'write', title: '生成成果', status: 'failed', updatedAt: 3 },
      ],
    });
    const projection = projectProfessionalPackTask(value);
    expect(projection).toMatchObject({ taskId: 'task-1', status: 'failed', currentStep: '生成成果', error: '执行失败', artifacts: [], canRetry: true });
    expect(JSON.stringify(projection)).not.toContain('must-not-enter-chat');
    expect(projection).not.toHaveProperty('result');
    expect(projection).not.toHaveProperty('checkpoint');
  });

  it('keeps pending review output out of delivery and blocks ordinary retry', () => {
    const review = { reviewId: 'review-1', stepId: 'approve', fingerprint: 'a'.repeat(64) };
    const projection = projectProfessionalPackTask(task({
      status: 'awaiting_action',
      checkpoint: { pendingReview: { ...review, stepOutput: { output: { files: [{ path: '/tmp/proposed.docx', size: 2 }] } } } },
      result: { outputs: { published: hostReceipt() } },
      steps: [{ key: 'approve', title: '人工复核', status: 'running', updatedAt: 2 }],
    }));
    expect(projection).toMatchObject({ status: 'awaiting_action', currentStep: '人工复核', pendingReview: review, artifacts: [], canRetry: false });
  });

  it('extracts complete artifacts only from direct host receipts in packExecutionResult.outputs and deduplicates retries', () => {
    const projection = projectProfessionalPackTask(task({
      status: 'completed',
      sensitive: true,
      result: {
        privateText: 'sensitive-result-body',
        outputs: {
          sourced: { path: '/tmp/source.xlsx', name: 'source.xlsx', type: 'application/octet-stream', size: 8, sha256: HASH },
          prepared: {
            path: 'artifact',
            deliveryPreparations: [{ artifacts: [{ ...publishedArtifact, path: '/tmp/planned.docx' }] }],
          },
          published: hostReceipt(),
          'repeated-publication-output': hostReceipt(),
          recorded: { result: { publications: [{ ...publishedArtifact, path: '/tmp/recorded-only.docx' }] } },
        },
      },
    }));
    expect(projection.artifacts).toEqual([{
      path: publishedArtifact.path,
      name: publishedArtifact.name,
      type: publishedArtifact.type,
      size: publishedArtifact.size,
      sha256: HASH,
    }]);
    expect(JSON.stringify(projection)).not.toContain('sensitive-result-body');
    expect(JSON.stringify(projection)).not.toContain('/tmp/planned.docx');
    expect(JSON.stringify(projection)).not.toContain('/tmp/recorded-only.docx');
  });

  it('supports the lawyer host publication projection without accepting legal plan kinds or invalid fallbacks', () => {
    const legalReceipt = {
      ...hostReceipt(),
      artifacts: [{ ...publishedArtifact, kind: 'source-material' }],
      publicationArtifacts: [{ ...publishedArtifact }],
    };
    expect(projectProfessionalPackTask(task({ status: 'completed', result: { outputs: { completed: legalReceipt } } })).artifacts)
      .toEqual([{ path: publishedArtifact.path, name: publishedArtifact.name, type: publishedArtifact.type, size: publishedArtifact.size, sha256: HASH }]);
    expect(projectProfessionalPackTask(task({
      status: 'completed',
      result: { outputs: { completed: { ...legalReceipt, publicationArtifacts: [{ ...publishedArtifact, sha256: 'invalid' }] } } },
    })).artifacts).toEqual([]);
  });

  it('fails closed for missing or contradictory receipt classification, generation and file metadata', () => {
    const invalidReceipts = [
      { ...hostReceipt(), classification: undefined, mode: undefined, testDraft: undefined, readyForFinalDelivery: undefined, ruleBasis: undefined },
      { ...hostReceipt(), classification: undefined },
      { ...hostReceipt(), classification: { ...classification, mode: 'final' } },
      { ...hostReceipt(), classification: { ...classification, mode: 'final', testDraft: false, readyForFinalDelivery: true } },
      { ...hostReceipt(), generationId: '' },
      { ...hostReceipt(), externalSubmission: true },
      { ...hostReceipt(), published: false },
      ...(['name', 'path', 'type', 'size', 'sha256'] as const).map((field) => ({
        ...hostReceipt(), artifacts: [{ ...publishedArtifact, [field]: undefined }],
      })),
      { ...hostReceipt(), artifacts: [{ ...publishedArtifact, sha256: 'not-a-hash' }] },
    ];
    const projection = projectProfessionalPackTask(task({
      status: 'completed',
      result: { outputs: Object.fromEntries(invalidReceipts.map((receipt, index) => [`invalid-${index}`, receipt])) },
    }));
    expect(projection.artifacts).toEqual([]);
  });

  it('does not promote completed plans or published-looking receipts from failed tasks', () => {
    const outputs = {
      prepared: { status: 'test', path: 'artifact', artifacts: [{ ...publishedArtifact }] },
      published: hostReceipt(),
    };
    expect(projectProfessionalPackTask(task({ status: 'completed', result: { outputs: { prepared: outputs.prepared } } })).artifacts).toEqual([]);
    for (const status of ['pending', 'running', 'failed', 'awaiting_action'] as const) {
      expect(projectProfessionalPackTask(task({ status, result: { outputs } })).artifacts).toEqual([]);
    }
  });

  it('inherits the paid-submission retry guard', () => {
    expect(projectProfessionalPackTask(task({ status: 'failed', checkpoint: { submissionStarted: true } })).canRetry).toBe(false);
    expect(projectProfessionalPackTask(task({ status: 'interrupted' })).canRetry).toBe(true);
  });
  it('does not offer ordinary retry for a terminal delivery rejection', () => {
    const rejected = task({
      status: 'failed', error: '人工驳回交付，未生成或发布本次交付成果',
      checkpoint: { terminalDeliveryRejection: { reviewId: 'review-1', stepId: 'confirm-delivery' } },
    });
    expect(projectProfessionalPackTask(rejected)).toMatchObject({ deliveryRejected: true, canRetry: false });
    expect(projectProfessionalPackTask(task({ status: 'failed', error: '人工驳回交付，未生成或发布本次交付成果' })).canRetry).toBe(false);
  });
});
