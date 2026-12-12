import { describe, expect, it } from 'vitest';
import {
  type IpCnEngineOutput,
  type IpCnReviewDecisions,
  type PatentClaimChartInput,
  run,
} from '../index';
import type {
  PatentClaimChartResult,
  PatentProcedureResult,
  PatentReviewDecisionInput,
} from '../src/engine/types';
import { markdownTableStructureErrors, patentAmendmentVersion, patentAmendmentVersionsInput, workProductMarkStructureErrors } from './fixtures';

function start(input = patentAmendmentVersionsInput()): IpCnEngineOutput {
  return run({ schemaVersion: 1, kind: 'patent', operation: 'run', input }) as IpCnEngineOutput;
}

function chart(output: IpCnEngineOutput): PatentClaimChartResult {
  return output.output.result as PatentClaimChartResult;
}

function procedure(output: IpCnEngineOutput): PatentProcedureResult {
  return chart(output).procedure!;
}

function currentDecisions(output: IpCnEngineOutput, adoptAllVersions = false): PatentReviewDecisionInput[] {
  const current = procedure(output);
  return [
    ...current.qaIssues.map((issue): PatentReviewDecisionInput => ({
      targetType: 'qa', targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
      decision: 'acknowledge', reviewer: 'TEST-ONLY-QA-REVIEWER', reason: '已核对当前来源与边界', decidedAt: '2026-02-01T00:00:00Z',
    })),
    ...current.reviewItems.map((item): PatentReviewDecisionInput => ({
      targetType: 'analysis', targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
      decision: item.subjectType === 'amendment-version' && !adoptAllVersions && item.subjectId !== 'version-a' ? 'not-adopt' : 'adopt',
      reviewer: 'TEST-ONLY-ATTORNEY', reason: item.subjectType === 'amendment-version' ? '代理师确认当前完整候选版本及答复影响' : '人工采用当前逐项工作底稿',
      decidedAt: '2026-02-01T00:00:00Z',
    })),
  ];
}

function reviewAll(output: IpCnEngineOutput, adoptAllVersions = false): IpCnEngineOutput {
  const claimRows = Object.fromEntries(chart(output).rows.map((row) => [row.id, {
    status: 'confirmed' as const, subjectRevision: row.review.subjectRevision,
    reviewer: 'TEST-ONLY-CLAIM-REVIEWER', note: '仅确认当前来源定位', decidedAt: '2026-02-01T00:00:00Z',
  }]));
  const decisions: IpCnReviewDecisions = { claimRows, patentProcedure: currentDecisions(output, adoptAllVersions) };
  return run({
    schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: output.output.revision, decisions,
  }, output.checkpoint) as IpCnEngineOutput;
}

function deliver(output: IpCnEngineOutput, status: 'draft' | 'final'): IpCnEngineOutput {
  return run({
    schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: output.output.revision,
    delivery: { generationId: `amendment-version-${status}` }, workProduct: { status },
  }, output.checkpoint) as IpCnEngineOutput;
}

function codes(output: IpCnEngineOutput): string[] {
  return procedure(output).qaIssues.map((issue) => issue.code);
}

describe('patent amendment versions 1.2.0 closed loop', () => {
  it('independently rebuilds complete DAGs, classifies every original/candidate claim and recalculates evidence-linked impacts', () => {
    const first = start();
    const versions = procedure(first).amendmentVersions;
    expect(versions).toHaveLength(2);
    expect(versions.every((version) => version.valid)).toBe(true);
    const selected = versions[0];
    expect(selected.originalDag.topologicalOrder).toEqual(['claim-1', 'claim-2']);
    expect(selected.candidateDag.topologicalOrder).toEqual(['claim-1', 'claim-2']);
    expect(selected.candidateDag.nodes.find((node) => node.claimId === 'claim-2')).toMatchObject({
      dependencyClaimIds: ['claim-1'], resolvedDependencyClaimIds: ['claim-1'],
      ownElementIds: ['claim-2:element:0', 'claim-2:element:1'],
    });
    expect(selected.originalFeatures).toHaveLength(3);
    expect(selected.candidateFeatures).toHaveLength(4);
    expect(selected.claimClassifications).toHaveLength(4);
    expect(selected.claimClassifications.map((claim) => claim.status)).toEqual(['unchanged', 'modified', 'unchanged', 'modified']);
    expect(selected.featureChanges.map((change) => change.change)).toEqual(['modified', 'added']);
    expect(selected.basisCoverage).toEqual({
      requiredChangeIds: ['change-modified', 'change-added'], coveredChangeIds: ['change-modified', 'change-added'], missingChangeIds: [],
    });
    expect(selected.featureChanges[1].basis?.resolvedSources[0]).toMatchObject({ sourceId: 'SOURCE-1', sha256: 'a'.repeat(64) });
    expect(selected.responseImpacts[0].classifications).toHaveLength(4);
    expect(selected.responseImpacts[0]).toMatchObject({
      recalculationRevision: 1, featureChangeIds: ['change-modified', 'change-added'],
      evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'],
      dispositionCounts: { retained: 2, 'revise-required': 2, withdrawn: 0, 'not-applicable': 0 },
    });
    expect(procedure(first).currentReview.finalDeliveryBlockers).toContain('ADOPTED_AMENDMENT_VERSION_REQUIRED');
    expect(first.output.report.content).toContain('多版本完整权项修改—依据覆盖—答复影响重算');
    expect(first.output.report.content).toContain('不表示可专利性、有效性或侵权结论');
    expect(first.output).not.toHaveProperty('patentability');
    expect(first.output).not.toHaveProperty('infringement');
  });

  it('does not misclassify unchanged claim text when host source enrichment differs', () => {
    const input = patentAmendmentVersionsInput();
    input.claims = input.claims.map((claim) => ({
      ...claim,
      source: { ...claim.source, sha256: 'c'.repeat(64), mimeType: 'text/plain', uri: 'file:///host-enriched/claims.txt' },
    }));
    const versions = procedure(start(input)).amendmentVersions;
    expect(input.claims[0].source.sha256).not.toBe(versions[0].claims[0].source.sha256);
    for (const version of versions) {
      expect(version.valid).toBe(true);
      expect(version.claimClassifications.map((claim) => claim.status)).toEqual(['unchanged', 'modified', 'unchanged', 'modified']);
    }
  });

  it('keeps each candidate full claim set and feature diff independent across versions', () => {
    const versions = procedure(start()).amendmentVersions;
    expect(versions[0].claims[1].text).toContain('设置于壳体内');
    expect(versions[1].claims[1].text).toContain('固定于壳体');
    expect(versions[0].candidateFeatures[3].text).toContain('设置于壳体内');
    expect(versions[1].candidateFeatures[3].text).toContain('固定于壳体');
    expect(versions[0].id).not.toBe(versions[1].id);
    expect(versions[0].candidateFeatures[3].id).not.toBe(versions[1].candidateFeatures[3].id);
    expect(versions[0].responseImpacts).not.toEqual(versions[1].responseImpacts);
  });

  it('fails closed for unknown and cyclic dependencies instead of emitting a partial authoritative DAG', () => {
    const missingInput = patentAmendmentVersionsInput();
    missingInput.procedure!.amendmentVersions![0].claims[1].references = ['99'];
    const missing = start(missingInput);
    expect(procedure(missing).amendmentVersions[0].valid).toBe(false);
    expect(procedure(missing).amendmentVersions[0].candidateDag.topologicalOrder).toEqual([]);
    expect(codes(missing)).toContain('AMENDMENT_CANDIDATE_DEPENDENCY_UNKNOWN');
    expect(procedure(missing).currentReview.finalDeliveryBlockers).toContain('AMENDMENT_VERSION_INVALID:version-a');
    expect(() => deliver(missing, 'final')).toThrow(/AMENDMENT_VERSION_INVALID|QA_PENDING/);

    const cyclicInput = patentAmendmentVersionsInput();
    cyclicInput.procedure!.amendmentVersions![0].claims[0].references = ['2'];
    const cyclic = start(cyclicInput);
    expect(procedure(cyclic).amendmentVersions[0].candidateDag.cyclicClaimIds).toEqual(['claim-1', 'claim-2']);
    expect(procedure(cyclic).amendmentVersions[0].candidateDag.topologicalOrder).toEqual([]);
    expect(codes(cyclic)).toContain('AMENDMENT_CANDIDATE_DEPENDENCY_CYCLE');
    expect(procedure(cyclic).amendmentVersions[0].responseImpacts[0].classifications.every((item) => item.featureChangeIds.length <= 2)).toBe(true);
  });

  it('requires current human basis locations for every added or modified feature', () => {
    const missingInput = patentAmendmentVersionsInput();
    delete missingInput.procedure!.amendmentVersions![0].featureChanges[1].basis;
    const missing = start(missingInput);
    expect(codes(missing)).toContain('AMENDMENT_BASIS_REQUIRED');
    expect(procedure(missing).amendmentVersions[0].basisCoverage.missingChangeIds).toContain('change-added');
    expect(procedure(missing).amendmentVersions[0].valid).toBe(false);

    const staleInput = patentAmendmentVersionsInput();
    staleInput.procedure!.amendmentVersions![0].featureChanges[0].basis!.confirmation = {
      status: 'confirmed', subjectRevision: 0, reviewer: 'TEST-ONLY-BASIS-LOCATOR',
    };
    const stale = start(staleInput);
    expect(codes(stale)).toContain('AMENDMENT_BASIS_CONFIRMATION_REQUIRED');
    expect(procedure(stale).amendmentVersions[0].featureChanges[0].basisCoverage).toBe('missing');
    expect(() => deliver(stale, 'final')).toThrow(/AMENDMENT_VERSION_INVALID|QA_PENDING/);
  });

  it('rejects incomplete feature and opinion classifications, including orphan opinions', () => {
    const featureInput = patentAmendmentVersionsInput();
    featureInput.procedure!.amendmentVersions![0].featureChanges = [featureInput.procedure!.amendmentVersions![0].featureChanges[0]];
    const feature = start(featureInput);
    expect(codes(feature)).toContain('AMENDMENT_CANDIDATE_FEATURE_CLASSIFICATION_REQUIRED');
    expect(procedure(feature).amendmentVersions[0].valid).toBe(false);

    const opinionInput = patentAmendmentVersionsInput();
    opinionInput.procedure!.amendmentVersions![0].opinionClassifications = [];
    const opinion = start(opinionInput);
    expect(codes(opinion)).toEqual(expect.arrayContaining([
      'AMENDMENT_ORPHAN_RESPONSE_OPINION', 'AMENDMENT_OPINION_CLASSIFICATION_INCOMPLETE',
    ]));
    expect(procedure(opinion).amendmentVersions[0].claimClassifications).toHaveLength(4);
    expect(procedure(opinion).amendmentVersions[0].responseImpacts[0].classifications).toEqual([]);
    expect(procedure(opinion).amendmentVersions[0].valid).toBe(false);
  });

  it('requires exactly one attorney-adopted version and carries only recomputed results into final delivery', () => {
    const first = start();
    const reviewed = reviewAll(first);
    expect(procedure(reviewed).currentReview).toMatchObject({
      amendmentVersionCount: 2, adoptedAmendmentVersionId: 'version-a', readyForFinalDelivery: true,
    });
    expect(procedure(reviewed).adoptedAmendmentVersionId).toBe('version-a');
    expect(procedure(reviewed).reviewItems.find((item) => item.id === 'amendment-version:version-b')?.status).toBe('not-adopted');
    const final = deliver(reviewed, 'final');
    expect(final.output.documentModel?.artifacts[0]).toMatchObject({ kind: 'json', model: { result: final.output.result } });
    expect(final.output.documentModel?.publication.externalSubmission).toBe(false);
    expect(final.output.report.content).toContain('当前唯一采用版本：version-a');
    expect(workProductMarkStructureErrors(final.output.report.content)).toEqual([]);

    const multiple = reviewAll(first, true);
    expect(procedure(multiple).currentReview.readyForFinalDelivery).toBe(false);
    expect(procedure(multiple).currentReview.finalDeliveryBlockers).toContain('MULTIPLE_ADOPTED_AMENDMENT_VERSIONS');
    expect(procedure(multiple).adoptedAmendmentVersionId).toBeUndefined();
    expect(() => deliver(multiple, 'final')).toThrow(/MULTIPLE_ADOPTED_AMENDMENT_VERSIONS/);
  });

  it('keeps combination and issue-mapping tables as standalone GFM blocks in r2/r3 reports', () => {
    const reviewed = reviewAll(start());
    const r2Input = structuredClone(reviewed.checkpoint.input) as PatentClaimChartInput;
    r2Input.procedure!.amendmentVersions![0].claims[1].text = '根据权利要求1所述的装置，还包括无线模块；所述无线模块可拆卸地设置于壳体内。';
    const r2 = run({
      schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: reviewed.output.revision, input: r2Input,
    }, reviewed.checkpoint) as IpCnEngineOutput;
    const r3Input = structuredClone(r2.checkpoint.input) as PatentClaimChartInput;
    for (const version of r3Input.procedure!.amendmentVersions ?? []) {
      for (const change of version.featureChanges) {
        if (change.basis) change.basis.confirmation = {
          ...change.basis.confirmation, status: 'confirmed', subjectRevision: 3, reviewer: 'TEST-ONLY-BASIS-LOCATOR-R3',
        };
      }
    }
    const r3 = run({
      schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: r2.output.revision, input: r3Input,
    }, r2.checkpoint) as IpCnEngineOutput;

    for (const [label, output, contentRevision] of [['r1', reviewed, 1], ['r2', r2, 2], ['r3', r3, 3]] as const) {
      const report = output.output.report.content;
      expect(procedure(output).currentReview.revision, label).toBe(contentRevision);
      expect(markdownTableStructureErrors(report), label).toEqual([]);
      expect(workProductMarkStructureErrors(report), label).toEqual([]);
      expect(report, label).toContain('\n\n| 组合特征 ID | 来源要素 | 权利要求 | 原文 | 依赖路径 |\n| --- | --- | --- | --- | --- |');
      expect(report, label).toContain('\n\n| 映射 | 特征 | 人工内容陈述 | 证据 | 反证 |\n| --- | --- | --- | --- | --- |');
    }
  });

  it('invalidates old adoption and basis review after revision, then recomputes at the new content revision', () => {
    const reviewed = reviewAll(start());
    const oldDecision = currentDecisions(reviewed).find((decision) => decision.targetId === 'amendment-version:version-a')!;
    const staleInput = structuredClone(reviewed.checkpoint.input) as PatentClaimChartInput;
    staleInput.procedure!.amendmentVersions![0].claims[1].text = '根据权利要求1所述的装置，还包括无线模块；所述无线模块可拆卸地设置于壳体内。';
    const stale = run({
      schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: reviewed.output.revision, input: staleInput,
    }, reviewed.checkpoint) as IpCnEngineOutput;
    expect(stale.checkpoint.contentRevision).toBe(2);
    expect(procedure(stale).reviewItems.every((item) => item.status === 'pending')).toBe(true);
    expect(procedure(stale).adoptedAmendmentVersionId).toBeUndefined();
    expect(procedure(stale).amendmentVersions[0].responseImpacts[0].recalculationRevision).toBe(2);
    expect(codes(stale)).toContain('AMENDMENT_BASIS_CONFIRMATION_REQUIRED');
    expect(() => run({
      schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: stale.output.revision,
      decisions: { patentProcedure: [oldDecision] },
    }, stale.checkpoint)).toThrow(/revision|fingerprint/);

    const repairedInput = structuredClone(stale.checkpoint.input) as PatentClaimChartInput;
    for (const version of repairedInput.procedure!.amendmentVersions ?? []) {
      for (const change of version.featureChanges) {
        if (change.basis) change.basis.confirmation = {
          ...change.basis.confirmation, subjectRevision: 3, reviewer: 'TEST-ONLY-BASIS-LOCATOR-R3', status: 'confirmed',
        };
      }
    }
    const repaired = run({
      schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: stale.output.revision, input: repairedInput,
    }, stale.checkpoint) as IpCnEngineOutput;
    expect(repaired.checkpoint.contentRevision).toBe(3);
    expect(procedure(repaired).amendmentVersions.every((version) => version.valid)).toBe(true);
    expect(procedure(repaired).amendmentVersions[0].responseImpacts[0].recalculationRevision).toBe(3);
    const reReviewed = reviewAll(repaired);
    expect(procedure(reReviewed).currentReview.readyForFinalDelivery).toBe(true);
    expect(procedure(reReviewed).decisionHistory.length).toBeGreaterThan(procedure(reviewed).decisionHistory.length);
    const r3Final = deliver(reReviewed, 'final');
    expect(workProductMarkStructureErrors(r3Final.output.report.content)).toEqual([]);
    expect(r3Final.output.report.content).toContain('答复影响重算 opinion-1 / r3');
  });

  it('rejects duplicate version IDs and evidence direction mismatches without silently merging records', () => {
    const duplicateInput = patentAmendmentVersionsInput();
    duplicateInput.procedure!.amendmentVersions![1].id = 'version-a';
    const duplicate = start(duplicateInput);
    expect(codes(duplicate)).toContain('DUPLICATE_AMENDMENT_VERSION_ID');
    expect(procedure(duplicate).amendmentVersions).toHaveLength(1);

    const evidenceInput = patentAmendmentVersionsInput();
    evidenceInput.procedure!.amendmentVersions![0].featureChanges[0].evidenceIds = ['counter-1'];
    const evidence = start(evidenceInput);
    expect(codes(evidence)).toContain('AMENDMENT_CHANGE_EVIDENCE_NOT_FOUND');
    expect(procedure(evidence).amendmentVersions[0].valid).toBe(false);
  });
});

describe('candidate fixture invariants', () => {
  it('can produce a complete version directly for graph-level consumers', () => {
    const version = patentAmendmentVersion('direct-version');
    expect(version.claims).toHaveLength(2);
    expect(version.opinionClassifications).toHaveLength(4);
  });
});
