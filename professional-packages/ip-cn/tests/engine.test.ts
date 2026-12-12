import { describe, expect, it } from 'vitest';
import { IP_CN_DISCLAIMER, type IpCnEngineOutput, type PatentClaimChartInput } from '../index';
import { run } from '../engine';
import type { IpEvidenceTimeline, PatentClaimChartResult, TrademarkComparisonResult } from '../src/engine/types';
import { patentInput, trademarkInput, workInput, workProductMarkStructureErrors } from './fixtures';

function patentRun(): IpCnEngineOutput {
  return run({ schemaVersion: 1, kind: 'patent', operation: 'run', input: patentInput() }) as IpCnEngineOutput;
}

describe('ip-cn standalone engine protocol', () => {
  it('runs patent chart, QA and Markdown with sources and no legal conclusion', () => {
    const result = patentRun();
    const chart = result.output.result as PatentClaimChartResult;
    expect(chart.rows.map((row) => row.status)).toEqual(['unlocated', 'located']);
    expect(result.output.qa.sources.map((item) => item.id)).toEqual(['SOURCE-1', 'SOURCE-2']);
    expect(result.output.report.content).toContain('仅供人工复核，不构成法律意见');
    expect(result.output.disclaimer).toBe(IP_CN_DISCLAIMER);
    expect(result.output).not.toHaveProperty('infringement');
    expect(result.output).not.toHaveProperty('validity');
    expect(result.checkpoint.revision).toBe(1);
    expect(globalThis.run).toBe(run);
  });

  it('accepts only explicitly confirmed manualLocations for the current claim/material revisions', () => {
    const input = patentInput();
    const baseManual = {
      elementId: 'claim-1:element:0', materialId: 'material-1', claimRevision: 1, materialRevision: 1,
      excerpt: '产品包括', source: { id: 'HUMAN-1', quality: 'manual' as const, locator: '说明书第2段开头', excerpt: '产品包括' },
      confirmation: { status: 'confirmed' as const, subjectRevision: 1, reviewer: '人工定位员', note: '已对照原件' },
    };
    const confirmed = run({ schemaVersion: 1, kind: 'patent', operation: 'run', input: { ...input, manualLocations: [baseManual] } }) as IpCnEngineOutput;
    expect((confirmed.output.result as PatentClaimChartResult).rows[0]).toMatchObject({ basis: 'manual', status: 'located', review: { status: 'confirmed' } });

    const unconfirmed = run({
      schemaVersion: 1, kind: 'patent', operation: 'run',
      input: { ...input, manualLocations: [{ ...baseManual, confirmation: { ...baseManual.confirmation, status: 'pending' as const } }] },
    }) as IpCnEngineOutput;
    expect((unconfirmed.output.result as PatentClaimChartResult).rows[0].basis).not.toBe('manual');
    expect(unconfirmed.output.qa.issues.map((issue) => issue.code)).toContain('MANUAL_LOCATION_NOT_CONFIRMED_FOR_REVISION');
  });

  it('revises full snapshots, advances subject revisions and invalidates stale manualLocations', () => {
    const first = patentRun();
    const next = structuredClone(first.checkpoint.input) as PatentClaimChartInput;
    next.claims[0].text = '一种装置，包括壳体；设置于壳体内的传感器；附加支架。';
    next.claims[0].revision = 2;
    next.claims[0].confirmation = { status: 'confirmed', subjectRevision: 2, reviewer: '测试复核员' };
    next.manualLocations = [{
      elementId: 'claim-1:element:2', materialId: 'material-1', claimRevision: 1, materialRevision: 1,
      excerpt: '附加支架。', source: { id: 'HUMAN-2', quality: 'manual', locator: '说明书末句' },
      confirmation: { status: 'confirmed', subjectRevision: 1 },
    }];
    const revised = run({ schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: 1, input: next }, first.checkpoint) as IpCnEngineOutput;
    expect(revised.checkpoint.revision).toBe(2);
    expect((revised.checkpoint.input as PatentClaimChartInput).claims[0]).toMatchObject({ revision: 2, confirmation: { status: 'confirmed', subjectRevision: 2 } });
    const chart = revised.output.result as PatentClaimChartResult;
    expect(chart.rows.find((row) => row.element.id === 'claim-1:element:2')).toMatchObject({ status: 'located', basis: 'verbatim' });
    expect(revised.output.qa.issues.map((issue) => issue.code)).toContain('MANUAL_LOCATION_NOT_CONFIRMED_FOR_REVISION');

    next.manualLocations = [{
      ...next.manualLocations[0], claimRevision: 2,
      confirmation: { status: 'confirmed', subjectRevision: 2, reviewer: '人工定位员', decidedAt: '2026-01-03T00:00:00Z' },
    }];
    const relocated = run({ schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: 2, input: next }, revised.checkpoint) as IpCnEngineOutput;
    const relocatedChart = relocated.output.result as PatentClaimChartResult;
    expect(relocatedChart.rows.find((row) => row.element.id === 'claim-1:element:2')).toMatchObject({ basis: 'manual', status: 'located' });
    expect(relocated.checkpoint.revision).toBe(3);
  });

  it('review changes decisions only and rejects stale subject revisions', () => {
    const first = patentRun();
    const rowId = (first.output.result as PatentClaimChartResult).rows[0].id;
    const reviewed = run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1,
      decisions: { claimRows: { [rowId]: { status: 'confirmed', subjectRevision: 1, reviewer: '复核员乙' } } },
    }, first.checkpoint) as IpCnEngineOutput;
    expect(reviewed.output.revision).toBe(2);
    expect((reviewed.output.result as PatentClaimChartResult).rows[0].review.status).toBe('confirmed');
    expect(reviewed.checkpoint.input).toEqual(first.checkpoint.input);
    expect(() => run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1,
      decisions: { claimRows: { [rowId]: { status: 'confirmed', subjectRevision: 2 } } },
    }, first.checkpoint)).toThrow(/subjectRevision/);
  });

  it('runs trademark normalization and goods comparison without inventing image bytes', () => {
    const result = run({ schemaVersion: 1, kind: 'trademark', operation: 'run', input: trademarkInput() }) as IpCnEngineOutput;
    const comparison = result.output.result as TrademarkComparisonResult;
    expect(comparison.text.status).toBe('same');
    expect(comparison.goodsRows[0].kind).toBe('exact-description');
    expect(comparison.left.image?.sha256).toBe(trademarkInput().left.image?.sha256);
    expect(result.output).not.toHaveProperty('confusion');
    expect(JSON.stringify(result.output)).not.toContain('data:image');
  });

  it('runs lossless work timeline with ambiguity, OCR warning and missing-timezone QA', () => {
    const result = run({ schemaVersion: 1, kind: 'work', operation: 'run', input: workInput() }) as IpCnEngineOutput;
    expect(result.output.result.kind).toBe('work');
    expect((result.output.result as IpEvidenceTimeline).earliest.status).toBe('ambiguous');
    expect(result.output.qa.warnings.some((warning) => warning.code === 'ocr')).toBe(true);
    expect(result.output.qa.issues.some((issue) => issue.code === 'EVIDENCE_TIMEZONE_UNKNOWN')).toBe(true);
    expect(result.output.report.content).toContain('最早的有来源主张');
    expect(result.output).not.toHaveProperty('ownership');
  });

  it('revises trademark/work subjects with optimistic lineage guards', () => {
    const tm = run({ schemaVersion: 1, kind: 'trademark', operation: 'run', input: trademarkInput() }) as IpCnEngineOutput;
    const tmNext = structuredClone(tm.checkpoint.input) as ReturnType<typeof trademarkInput>;
    tmNext.left.text = '云岭B';
    tmNext.left.revision = 2;
    tmNext.left.review = { status: 'confirmed', subjectRevision: 2, reviewer: '复核员丙' };
    const tmRevised = run({ schemaVersion: 1, kind: 'trademark', operation: 'revise', expectedRevision: 1, input: tmNext }, tm.checkpoint) as IpCnEngineOutput;
    expect((tmRevised.output.result as TrademarkComparisonResult).text.status).toBe('different');
    expect(tmRevised.checkpoint.revision).toBe(2);

    const work = run({ schemaVersion: 1, kind: 'work', operation: 'run', input: workInput() }) as IpCnEngineOutput;
    const workNext = structuredClone(work.checkpoint.input) as ReturnType<typeof workInput>;
    workNext.events[0].occurredAt = '2023';
    workNext.events[0].revision = 2;
    workNext.events[0].review = { status: 'confirmed', subjectRevision: 2, reviewer: '复核员丙' };
    const workRevised = run({ schemaVersion: 1, kind: 'work', operation: 'revise', expectedRevision: 1, input: workNext }, work.checkpoint) as IpCnEngineOutput;
    expect((workRevised.output.result as IpEvidenceTimeline).earliest.assertion?.eventId).toBe('event-year');
    expect((workRevised.checkpoint.input as ReturnType<typeof workInput>).events[0].review?.subjectRevision).toBe(2);
    expect(() => run({ schemaVersion: 1, kind: 'work', operation: 'deliver', expectedRevision: 1, delivery: { generationId: 'invalid-work-generation' } }, workRevised.checkpoint)).toThrow(/expectedRevision/);
  });

  it('deliver emits a document model and host requests, never fake DOCX/PDF/archive descriptors', () => {
    const first = run({ schemaVersion: 1, kind: 'trademark', operation: 'run', input: trademarkInput() }) as IpCnEngineOutput;
    const delivered = run({ schemaVersion: 1, kind: 'trademark', operation: 'deliver', expectedRevision: 1, delivery: { generationId: 'ip-trademark-generation' } }, first.checkpoint) as IpCnEngineOutput;
    const model = delivered.output.documentModel!;
    expect(model).toMatchObject({
      generationId: 'ip-trademark-generation', mode: 'draft', testDraft: false, readyForFinalDelivery: false,
      classification: { mode: 'draft', testDraft: false, readyForFinalDelivery: false },
    });
    expect(model.ruleBasis.kind).toBe('rule-free-deterministic');
    expect(model.imageSourceIds).toEqual(['left-image', 'right-image']);
    expect(workProductMarkStructureErrors(delivered.output.report.content)).toEqual([]);
    expect(model.publication).toEqual({ mode: 'immutable-new-generation', requiresReview: true, externalSubmission: false });
    expect(model.artifacts.filter((artifact) => artifact.kind === 'docx' || artifact.kind === 'pdf')).toEqual([
      expect.objectContaining({ renderer: 'host-required', sourceModel: 'documentModel' }),
      expect.objectContaining({ renderer: 'host-required', sourceModel: 'documentModel' }),
    ]);
    for (const artifact of model.artifacts) {
      expect(artifact).not.toHaveProperty('bytes');
      expect(artifact).not.toHaveProperty('size');
      expect(artifact).not.toHaveProperty('sha256');
    }
    expect(delivered.checkpoint.input).toEqual(first.checkpoint.input);
    expect(delivered.checkpoint.revision).toBe(first.checkpoint.revision);
    expect(delivered.checkpoint.deliveryPreparations?.at(-1)).toEqual(model);
    expect(delivered.checkpoint.publications).toBeUndefined();
  });

  it('rejects malformed protocol use instead of silently creating or replacing lineage', () => {
    const first = patentRun();
    expect(() => run({ schemaVersion: 1, kind: 'patent', operation: 'run', input: patentInput() }, first.checkpoint)).toThrow(/不接受/);
    expect(() => run({ schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1, decisions: {} }, first.checkpoint)).toThrow(/至少需要/);
    expect(() => run({ schemaVersion: 1, kind: 'work', operation: 'deliver', expectedRevision: 1, delivery: { generationId: 'invalid-work-generation' } }, first.checkpoint)).toThrow(/kind/);
  });
});
