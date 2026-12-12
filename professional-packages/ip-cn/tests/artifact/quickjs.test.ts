import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, Scope, type QuickJSContext } from 'quickjs-emscripten';
import { describe, expect, it } from 'vitest';
import type { IpCnCheckpoint, IpCnEngineOutput, IpCnEngineRequest } from '../../api';
import type {
  PatentClaimChartInput,
  PatentClaimChartResult,
  PatentProcedureResult,
  PatentReviewDecisionInput,
} from '../../src/engine/types';
import { markdownTableStructureErrors, patentAmendmentVersionsInput, patentInput, workProductMarkStructureErrors } from '../fixtures';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function invokeRaw<T>(context: QuickJSContext, request: unknown, checkpoint?: IpCnCheckpoint): T {
  return Scope.withScope((scope) => {
    const invoker = scope.manage(context.unwrapResult(context.evalCode(`(function (inputJson, checkpointJson) {
      var parsedCheckpoint = checkpointJson === undefined ? undefined : JSON.parse(checkpointJson);
      var result = globalThis.run(JSON.parse(inputJson), parsedCheckpoint);
      return JSON.stringify(result);
    })`)));
    const inputHandle = scope.manage(context.newString(JSON.stringify(request)));
    const checkpointHandle = checkpoint === undefined ? context.undefined : scope.manage(context.newString(JSON.stringify(checkpoint)));
    const serialized = scope.manage(context.unwrapResult(context.callFunction(invoker, context.undefined, [inputHandle, checkpointHandle])));
    return JSON.parse(context.getString(serialized)) as T;
  });
}

function invoke(context: QuickJSContext, request: IpCnEngineRequest, checkpoint?: IpCnCheckpoint): IpCnEngineOutput {
  return invokeRaw<IpCnEngineOutput>(context, request, checkpoint);
}

function expectAmendmentReportTables(output: IpCnEngineOutput): void {
  const report = output.output.report.content;
  expect(markdownTableStructureErrors(report)).toEqual([]);
  expect(workProductMarkStructureErrors(report)).toEqual([]);
  expect(report).toContain('\n\n| 组合特征 ID | 来源要素 | 权利要求 | 原文 | 依赖路径 |\n| --- | --- | --- | --- | --- |');
  expect(report).toContain('\n\n| 映射 | 特征 | 人工内容陈述 | 证据 | 反证 |\n| --- | --- | --- | --- | --- |');
}

describe('bundled runtime/engine.js in actual QuickJS', () => {
  it('executes synchronously and resumes its own checkpoint for a host-only delivery model', async () => {
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(64 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      const code = await readFile(path.join(root, 'runtime', 'engine.js'), 'utf8');
      Scope.withScope((scope) => scope.manage(context.unwrapResult(context.evalCode(code, 'runtime/engine.js', { type: 'global' }))));
      const first = invoke(context, { schemaVersion: 1, kind: 'patent', operation: 'run', input: patentInput() });
      expect(first.output.kind).toBe('patent');
      expect(first.output.generatorVersion).toBe('ip-cn-professional-pack-2.0.0');
      expect(first.output.workbook.artifactStage).toBe('plan-only-no-file-created');
      expect((first.output.result as PatentClaimChartResult).rows).toHaveLength(2);
      expect(first.checkpoint.packId).toBe('ip-cn');
      expect(first.output.report.content).toContain('不构成法律意见');
      expect(markdownTableStructureErrors(first.output.report.content)).toEqual([]);

      const delivered = invoke(context, { schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: 1, delivery: { generationId: 'quickjs-ip-generation' } }, first.checkpoint);
      expect(delivered.output.documentModel?.artifacts.map((artifact) => artifact.kind)).toEqual(['json', 'markdown', 'docx', 'pdf']);
      expect(delivered.output.documentModel?.publication.externalSubmission).toBe(false);
      expect(delivered.output.documentModel?.workbook).toEqual(delivered.output.workbook);
      expect(delivered.output.documentModel?.artifacts[2]).not.toHaveProperty('bytes');
      expect(workProductMarkStructureErrors(delivered.output.report.content)).toEqual([]);
      expect(runtime.hasPendingJob()).toBe(false);
    } finally {
      context.dispose();
      runtime.dispose();
    }
  });

  it('runs multi-version DAG/basis/impact review, final gating and revision invalidation in QuickJS', async () => {
    const quickJS = await newQuickJSWASMModule();
    const runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(64 * 1024 * 1024);
    runtime.setMaxStackSize(1024 * 1024);
    const context = runtime.newContext();
    try {
      const code = await readFile(path.join(root, 'runtime', 'engine.js'), 'utf8');
      Scope.withScope((scope) => scope.manage(context.unwrapResult(context.evalCode(code, 'runtime/engine.js', { type: 'global' }))));
      const first = invoke(context, { schemaVersion: 1, kind: 'patent', operation: 'run', input: patentAmendmentVersionsInput() });
      const firstProcedure = (first.output.result as PatentClaimChartResult).procedure as PatentProcedureResult;
      expect(firstProcedure.amendmentVersions.map((version) => [version.id, version.valid, version.candidateDag.topologicalOrder])).toEqual([
        ['version-a', true, ['claim-1', 'claim-2']], ['version-b', true, ['claim-1', 'claim-2']],
      ]);
      expect(firstProcedure.amendmentVersions[0].basisCoverage.coveredChangeIds).toEqual(['change-modified', 'change-added']);
      expect(firstProcedure.amendmentVersions[0].responseImpacts[0].counterEvidenceIds).toEqual(['counter-1']);
      expectAmendmentReportTables(first);

      const patentProcedure: PatentReviewDecisionInput[] = [
        ...firstProcedure.qaIssues.map((issue) => ({
          targetType: 'qa' as const, targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
          decision: 'acknowledge' as const, reviewer: 'QUICKJS-QA', reason: '核对当前来源 QA',
        })),
        ...firstProcedure.reviewItems.map((item) => ({
          targetType: 'analysis' as const, targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
          decision: item.subjectType === 'amendment-version' && item.subjectId !== 'version-a' ? 'not-adopt' as const : 'adopt' as const,
          reviewer: 'QUICKJS-ATTORNEY', reason: '代理师复核当前完整版本和重算影响',
        })),
      ];
      const claimRows = Object.fromEntries((first.output.result as PatentClaimChartResult).rows.map((row) => [row.id, {
        status: 'confirmed' as const, subjectRevision: row.review.subjectRevision, reviewer: 'QUICKJS-CLAIM-REVIEWER',
      }]));
      const reviewed = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 1, decisions: { claimRows, patentProcedure },
      }, first.checkpoint);
      const reviewedProcedure = (reviewed.output.result as PatentClaimChartResult).procedure as PatentProcedureResult;
      expect(reviewedProcedure.currentReview.readyForFinalDelivery).toBe(true);
      expect(reviewedProcedure.adoptedAmendmentVersionId).toBe('version-a');
      const final = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: 2,
        delivery: { generationId: 'quickjs-amendment-version-final' }, workProduct: { status: 'final' },
      }, reviewed.checkpoint);
      expect(final.output.documentModel?.publication.externalSubmission).toBe(false);
      expect(final.output.report.content).toContain('当前唯一采用版本：version-a');
      expectAmendmentReportTables(final);

      const next = structuredClone(reviewed.checkpoint.input) as PatentClaimChartInput;
      next.procedure!.amendmentVersions![0].claims[1].text = '根据权利要求1所述的装置，还包括无线模块；所述无线模块可拆卸地设置于壳体内。';
      for (const version of next.procedure!.amendmentVersions ?? []) {
        for (const change of version.featureChanges) {
          if (change.basis) change.basis.confirmation = { ...change.basis.confirmation, subjectRevision: 2, status: 'confirmed' };
        }
      }
      const revised = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: 2, input: next,
      }, reviewed.checkpoint);
      const revisedProcedure = (revised.output.result as PatentClaimChartResult).procedure as PatentProcedureResult;
      expect(revised.checkpoint.contentRevision).toBe(2);
      expect(revisedProcedure.amendmentVersions.every((version) => version.valid)).toBe(true);
      expect(revisedProcedure.amendmentVersions[0].responseImpacts[0].recalculationRevision).toBe(2);
      expect(revisedProcedure.reviewItems.every((item) => item.status === 'pending')).toBe(true);
      expect(revisedProcedure.adoptedAmendmentVersionId).toBeUndefined();
      expectAmendmentReportTables(revised);
      const oldAdoption = patentProcedure.find((decision) => decision.targetId === 'amendment-version:version-a')!;
      expect(() => invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: 3, decisions: { patentProcedure: [oldAdoption] },
      }, revised.checkpoint)).toThrow(/revision|fingerprint/);

      const repairedInput = structuredClone(revised.checkpoint.input) as PatentClaimChartInput;
      for (const version of repairedInput.procedure!.amendmentVersions ?? []) {
        for (const change of version.featureChanges) {
          if (change.basis) change.basis.confirmation = {
            ...change.basis.confirmation, subjectRevision: 3, status: 'confirmed', reviewer: 'QUICKJS-BASIS-REVIEWER-R3',
          };
        }
      }
      const repaired = invoke(context, {
        schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: 3, input: repairedInput,
      }, revised.checkpoint);
      const repairedProcedure = (repaired.output.result as PatentClaimChartResult).procedure as PatentProcedureResult;
      expect(repaired.checkpoint.contentRevision).toBe(3);
      expect(repairedProcedure.amendmentVersions.every((version) => version.valid)).toBe(true);
      expect(repairedProcedure.amendmentVersions[0].responseImpacts[0].recalculationRevision).toBe(3);
      expectAmendmentReportTables(repaired);
      expect(runtime.hasPendingJob()).toBe(false);
    } finally {
      context.dispose();
      runtime.dispose();
    }
  });
});
