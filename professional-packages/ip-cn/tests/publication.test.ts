import { describe, expect, it } from 'vitest';
import type { IpCnDocumentModel, IpCnEngineOutput, IpCnEngineRequest } from '../api';
import { run } from '../engine';
import { recordIpCnPublication } from '../publication';
import { trademarkInput } from './fixtures';

function receipt(model: IpCnDocumentModel) {
  const names = [...model.artifacts.map((artifact) => artifact.relativePath), 'manifest.json', 'ip-cn-delivery.zip'];
  return {
    published: true as const,
    externalSubmission: false as const,
    generationId: model.generationId,
    mode: model.mode,
    testDraft: model.testDraft,
    readyForFinalDelivery: model.readyForFinalDelivery,
    ruleBasis: model.ruleBasis,
    classification: model.classification,
    artifacts: names.map((name, index) => ({
      name,
      path: `/published/${name}`,
      type: name.endsWith('.zip') ? 'application/zip' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream',
      size: index + 1,
      sha256: 'a'.repeat(64),
    })),
  };
}

describe('ip-cn publication history', () => {
  it('binds real receipts to the current model and carries immutable history into revisions', () => {
    const first = run({ schemaVersion: 1, kind: 'trademark', operation: 'run', input: trademarkInput() }) as IpCnEngineOutput;
    const delivered = run({
      schemaVersion: 1, kind: 'trademark', operation: 'deliver', expectedRevision: 1,
      delivery: { generationId: 'ip-publication-draft' },
    }, first.checkpoint) as IpCnEngineOutput;
    const model = delivered.output.documentModel!;
    expect(delivered.checkpoint.publications).toBeUndefined();
    const recorded = run({ action: 'record-publication', ...receipt(model) } as unknown as IpCnEngineRequest, delivered.checkpoint) as IpCnEngineOutput;
    expect(recorded.output.publication).toMatchObject({
      generationId: 'ip-publication-draft', revision: 1, mode: 'draft', testDraft: false,
      sourceFingerprint: model.sourceFingerprint, externalSubmission: false,
    });
    expect(recorded.output.publications).toHaveLength(1);
    expect(recorded.output.publication?.artifacts.every((artifact) => artifact.size > 0 && artifact.type && artifact.sha256)).toBe(true);

    const next = structuredClone(recorded.checkpoint.input) as ReturnType<typeof trademarkInput>;
    next.left.text = '修订后的标识';
    next.left.revision = 2;
    next.left.review = { status: 'confirmed', subjectRevision: 2, reviewer: 'TEST-REVIEWER' };
    const revised = run({
      schemaVersion: 1, kind: 'trademark', operation: 'revise', expectedRevision: 1, input: next,
    }, recorded.checkpoint) as IpCnEngineOutput;
    expect(revised.checkpoint.publications).toHaveLength(1);
    expect(revised.output.publications?.[0].generationId).toBe('ip-publication-draft');
    expect(() => recordIpCnPublication(recorded.checkpoint, receipt(model))).toThrow('已存在');
    expect(() => recordIpCnPublication(delivered.checkpoint, { ...receipt(model), mode: 'final' })).toThrow('分类');
    expect(() => recordIpCnPublication(delivered.checkpoint, {
      ...receipt(model), artifacts: receipt(model).artifacts.slice(1),
    })).toThrow('缺少计划成果');
  });
});
