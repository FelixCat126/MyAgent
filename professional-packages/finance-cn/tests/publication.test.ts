import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import type { FinanceEngineCheckpoint, FinanceEngineInput } from '../src/engine-types';
import { recordFinancePublication } from '../src/publication';
import { financeRunInput } from './fixtures';

const HASH = 'a'.repeat(64);

function prepared() {
  const first = runFinanceEngine(financeRunInput());
  return runFinanceEngine({
    operation: 'deliver', requestId: 'finance-request-v1', revision: 1,
    delivery: { generationId: 'generation-v1' },
  }, first.checkpoint).checkpoint;
}

function receiptFields(checkpoint: FinanceEngineCheckpoint) {
  const plan = checkpoint.deliveryPreparations.at(-1)!;
  return {
    published: true as const,
    externalSubmission: false as const,
    generationId: plan.generationId,
    mode: plan.mode,
    testDraft: plan.testDraft,
    readyForFinalDelivery: plan.review.readyForFinalDelivery,
    classification: plan.archive.manifest.content.classification,
  };
}

function validArtifacts(checkpoint: FinanceEngineCheckpoint) {
  const plan = checkpoint.deliveryPreparations.at(-1)!;
  const names = [...plan.archive.entries.map((entry) => entry.name), plan.archive.manifest.name, plan.archive.name];
  return names.map((name, index) => ({
    name,
    path: `/published/${name}`,
    sha256: HASH,
    size: (index + 1) * 100,
    type: name.endsWith('.docx')
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : name.endsWith('.pdf') ? 'application/pdf'
      : name.endsWith('.xlsx')
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : name.endsWith('.zip') ? 'application/zip' : 'application/json',
  }));
}

describe('finance publication receipts', () => {
  it('keeps the recorded projection and checkpoint compact once the receipt is authoritative', () => {
    const checkpoint = prepared();
    const recorded = runFinanceEngine({
      action: 'record-publication', ...receiptFields(checkpoint), artifacts: validArtifacts(checkpoint),
    } as unknown as FinanceEngineInput, checkpoint);
    expect(recorded.output.result.deliveryPreparations).toEqual([]);
    expect(recorded.output.result.publications).toHaveLength(1);
    // Recording consumes the prepared plan; the full artifact list now lives in publications.
    expect(recorded.checkpoint?.deliveryPreparations).toEqual([]);
  });

  it('adds only a complete receipt bound to the current prepared delivery', () => {
    const checkpoint = prepared();
    const recorded = recordFinancePublication(checkpoint, {
      ...receiptFields(checkpoint),
      artifacts: validArtifacts(checkpoint),
    });
    expect(recorded.publications).toHaveLength(1);
    expect(recorded.publications[0]).toMatchObject({
      generationId: 'generation-v1', lineageId: 'finance-request-v1', revision: 1,
      mode: 'draft', testDraft: false,
    });
    expect(recorded.publications[0].artifacts.map((artifact) => artifact.kind)).toEqual(['explanation', 'explanation', 'workbook', 'run', 'manifest', 'archive']);
    expect(recorded.publications[0].artifacts.map(({ size, type }) => ({ size, type }))).toEqual([
      { size: 100, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
      { size: 200, type: 'application/pdf' },
      { size: 300, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
      { size: 400, type: 'application/json' },
      { size: 500, type: 'application/json' },
      { size: 600, type: 'application/zip' },
    ]);
    expect(checkpoint.publications).toEqual([]);
  });

  it('rejects a manifest-only receipt through the signed record-publication engine action', () => {
    const checkpoint = prepared();
    expect(() => runFinanceEngine({
      ...receiptFields(checkpoint),
      action: 'record-publication',
      artifacts: [{ name: 'manifest.json', path: '/published/manifest.json', sha256: HASH, size: 40, type: 'application/json' }],
    } as unknown as FinanceEngineInput, checkpoint)).toThrow('精确覆盖');
    expect(checkpoint.publications).toEqual([]);
  });

  it('rejects every missing planned file, unplanned names and duplicates', () => {
    const checkpoint = prepared();
    const fields = receiptFields(checkpoint);
    const plan = checkpoint.deliveryPreparations.at(-1)!;
    const artifacts = validArtifacts(checkpoint);
    const requiredNames = [plan.workbook.name, plan.document.name, plan.pdf.name, plan.archive.manifest.name, 'run.json', plan.archive.name];
    for (const name of requiredNames) {
      expect(() => recordFinancePublication(checkpoint, {
        ...fields, artifacts: artifacts.filter((artifact) => artifact.name !== name),
      })).toThrow('精确覆盖');
    }
    expect(() => recordFinancePublication(checkpoint, {
      ...fields,
      artifacts: [...artifacts, { name: '计划外.zip', path: '/published/计划外.zip', sha256: HASH, size: 600, type: 'application/zip' }],
    })).toThrow('精确覆盖');
    expect(() => recordFinancePublication(checkpoint, {
      ...fields, artifacts: [...artifacts, artifacts[0]!],
    })).toThrow('精确覆盖');
    expect(checkpoint.publications).toEqual([]);
  });

  it('rejects forged, mismatched, duplicate-generation or invalid-metadata receipts', () => {
    const checkpoint = prepared();
    const fields = receiptFields(checkpoint);
    const artifacts = validArtifacts(checkpoint);
    expect(() => recordFinancePublication(checkpoint, { ...fields, published: false, artifacts: [] })).toThrow(/真实/);
    expect(() => recordFinancePublication(checkpoint, {
      ...fields, generationId: 'other-generation', artifacts,
    })).toThrow(/一致/);
    expect(() => recordFinancePublication(checkpoint, {
      ...fields,
      artifacts: artifacts.map((artifact, index) => index === 0 ? { ...artifact, sha256: 'invalid' } : artifact),
    })).toThrow(/SHA-256/);
    const { size: _size, ...withoutSize } = artifacts[0]!;
    expect(() => recordFinancePublication(checkpoint, {
      ...fields, artifacts: [withoutSize, ...artifacts.slice(1)],
    })).toThrow(/大小、类型/);
    const recorded = recordFinancePublication(checkpoint, { ...fields, artifacts });
    expect(() => recordFinancePublication(recorded, { ...fields, artifacts })).toThrow(/已存在/);
  });

  it('rejects missing or plan-mismatched mode/testDraft without adding history', () => {
    const checkpoint = prepared();
    const fields = receiptFields(checkpoint);
    const { mode: _mode, ...withoutMode } = fields;
    const { testDraft: _testDraft, ...withoutTestDraft } = fields;
    for (const receipt of [
      withoutMode,
      withoutTestDraft,
      { ...fields, mode: 'final' },
      { ...fields, testDraft: true },
      { ...fields, classification: { ...fields.classification, mode: 'final' } },
    ]) {
      expect(() => recordFinancePublication(checkpoint, { ...receipt, artifacts: validArtifacts(checkpoint) })).toThrow(/mode\/scope\/fingerprint|classification/);
    }
    expect(checkpoint.publications).toEqual([]);
  });
});
