// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { unzipSync } from "fflate";
import { createFixtureDir, createPackService, settleTask } from "./realPacks.helpers";

vi.mock("../ipc/researchBrowser", () => ({ ResearchBrowserSession: class { async close() {} } }));
vi.mock("../ipc/documentAnalysisWorker", async () => {
  const { compareSemanticDocuments } = await import("../../src/features/semanticDiff/engine");
  return { compareSemanticDocumentsInWorker: async (left: any, right: any) => compareSemanticDocuments(left, right) };
});
vi.mock("../utils/documentBuffer", () => ({
  documentBuffer: async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595.28, 841.89]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText("Professional pack real-file integration", { x: 36, y: 780, size: 12, font });
    return Buffer.from(await pdf.save());
  },
}));
vi.mock("../ipc/evidenceRepository", () => ({ registerEvidenceArtifactNow: async () => ({ id: "evidence-test" }) }));

let fixture = "";
beforeEach(async () => { fixture = await createFixtureDir(); });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });
import { patentProcedureInput, patentRestorationInput, trademarkInput } from "../../professional-packages/ip-cn/tests/fixtures";

describe("real signed ip-cn pack through shared task service", () => {
  it('runs IP real PNG/JPEG preflight with decoded content, redaction and no business lineage', async () => {
    const canvas = createCanvas(48, 32);
    const context = canvas.getContext('2d');
    context.fillStyle = '#155e75'; context.fillRect(0, 0, 48, 32);
    const leftPath = path.join(fixture, 'ip-preflight-left-secret.png');
    await fs.writeFile(leftPath, canvas.toBuffer('image/png'));
    context.fillStyle = '#0f766e'; context.fillRect(0, 0, 48, 32);
    const rightPath = path.join(fixture, 'ip-preflight-right-secret.jpg');
    await fs.writeFile(rightPath, canvas.toBuffer('image/jpeg'));
    const host = await createPackService(fixture, 'ip-cn', [leftPath, rightPath]);
    await host.grantSources('host.material.freeze');
    await host.grantSources('host.image.metadata');
    const input = trademarkInput() as any;
    for (const [side, sourceId, mimeType] of [['left', 'left-image', 'image/png'], ['right', 'right-image', 'image/jpeg']] as const) {
      const source = { id: sourceId, quality: 'verified-copy', title: `TEST-ONLY-${side}-SENSITIVE` };
      input[side].sources = [source];
      input[side].goods[0].sources = [source];
      input[side].image.source = { ...source, mimeType };
      input[side].image.mimeType = mimeType;
    }
    const started = await host.service.run({
      requestId: 'ip-preflight-task', packId: 'ip-cn', executionId: 'ip-cn-trademark-preflight', operation: 'run',
      input: {
        requestId: 'ip-preflight-source', engineRequest: { schemaVersion: 1, kind: 'trademark', operation: 'run', input },
        sources: [
          { sourceId: 'left-image', path: leftPath, name: path.basename(leftPath), mimeType: 'image/png' },
          { sourceId: 'right-image', path: rightPath, name: path.basename(rightPath), mimeType: 'image/jpeg' },
        ],
      },
      grantIds: ['selected-host.material.freeze', 'selected-host.image.metadata'], actionId: 'preflight-trademark', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, started);
    const outputs = (completed.result as any).outputs;
    const [leftBytes, rightBytes] = await Promise.all([fs.readFile(leftPath), fs.readFile(rightPath)]);
    expect(outputs.preflight).toMatchObject({
      currentStep: 'preflight', preflightOnly: true, kind: 'trademark', revision: 1,
      text: { status: 'same' }, goods: { status: 'exact-description', comparisonRowCount: 1, exactDescriptionCount: 1 },
      images: {
        left: { mimeType: 'image/png', width: 48, height: 32, byteLength: leftBytes.length, sha256: createHash('sha256').update(leftBytes).digest('hex') },
        right: { mimeType: 'image/jpeg', width: 48, height: 32, byteLength: rightBytes.length, sha256: createHash('sha256').update(rightBytes).digest('hex') },
      },
      boundary: {
        imageSimilarity: 'not-performed', confusionAssessment: 'not-performed', legalConclusion: 'not-provided',
        checkpointCreated: false, reportCreated: false, deliveryCreated: false, publicationCreated: false, externalSubmission: false,
      },
    });
    expect(outputs.review).toBeUndefined();
    expect((completed.checkpoint as any).stepOutputs['ip-cn-trademark-preflight'].checkpoint).toBeUndefined();
    const serialized = JSON.stringify(outputs.preflight);
    for (const sentinel of ['云 岭Ａ', '云岭a', '广告宣传', 'TEST-ONLY-left-SENSITIVE', 'TEST-ONLY-right-SENSITIVE', leftPath, rightPath, 'left-image', 'right-image']) {
      expect(serialized).not.toContain(sentinel);
    }
    expect(serialized).not.toMatch(/originalPath|snapshotPath|sourcePath|file:\/\/|leftNormalized|rightNormalized|similarityScore|confusionLikelihood/);
    await expect(fs.access(path.join(host.outputRoot, 'published'))).rejects.toMatchObject({ code: 'ENOENT' });
    for (const [operation, executionId, actionId] of [
      ['review', 'ip-cn-review', 'review-current'], ['revise', 'ip-cn-revise', 'revise-current'], ['deliver', 'ip-cn-deliver', 'deliver-current'],
    ] as const) {
      await expect(host.service.createTask({
        requestId: `ip-preflight-${operation}-forbidden`, packId: 'ip-cn', executionId, operation,
        parentTaskId: completed.id, input: { operation }, actionId, expectedOrigin: host.origin,
      })).rejects.toMatchObject({ code: 'PREFLIGHT_PARENT_NOT_ALLOWED' });
    }
    expect(host.ledger.state.tasks).toHaveLength(1);
  }, 30_000);

  it('runs IP trademark review and publishes actual image DOCX/PDF/ZIP', async () => {
    const canvas = createCanvas(48, 32);
    const context = canvas.getContext('2d');
    context.fillStyle = '#155e75'; context.fillRect(0, 0, 48, 32);
    const leftPath = path.join(fixture, 'left.png');
    await fs.writeFile(leftPath, canvas.toBuffer('image/png'));
    context.fillStyle = '#0f766e'; context.fillRect(0, 0, 48, 32);
    const rightPath = path.join(fixture, 'right.jpg');
    await fs.writeFile(rightPath, canvas.toBuffer('image/jpeg'));
    const host = await createPackService(fixture, 'ip-cn', [leftPath, rightPath]);
    await host.grantSources('host.material.freeze');
    await host.grantSources('host.image.metadata');
    const source = (id: string) => ({ id, quality: 'original' });
    const sign = (id: string, sourceId: string, text: string) => ({
      id, text, revision: 1, sources: [source(sourceId)],
      image: { uri: '', mimeType: sourceId === 'left' ? 'image/png' : 'image/jpeg', width: 0, height: 0, byteLength: 0, sha256: '', source: source(sourceId) },
      goods: [{ id: `${id}-goods`, description: '计算机软件', classNumber: 9, classificationVersion: 'NCL-12-2026', sources: [source(sourceId)] }],
    });
    const engineRequest = { schemaVersion: 1, kind: 'trademark', operation: 'run', input: { left: sign('left', 'left', 'ＡＢＣ'), right: sign('right', 'right', 'abc') } };
    const sources = [{ sourceId: 'left', path: leftPath, name: 'left.png', mimeType: 'image/png' }, { sourceId: 'right', path: rightPath, name: 'right.jpg', mimeType: 'image/jpeg' }];
    const grantIds = ['selected-host.material.freeze', 'selected-host.image.metadata'];
    const started = await host.service.run({ requestId: 'ip-task', packId: 'ip-cn', executionId: 'ip-cn-run', operation: 'run', input: { requestId: 'ip-source', engineRequest, sources }, grantIds, actionId: 'run-trademark', expectedOrigin: host.origin });
    const completed = await settleTask(host.ledger, host.service, started);
    expect(completed.status).toBe('completed');
    const delivered = await host.service.run({
      requestId: 'ip-delivery-task', packId: 'ip-cn', executionId: 'ip-cn-deliver', operation: 'deliver', parentTaskId: completed.id,
      input: { requestId: 'ip-source', schemaVersion: 1, kind: 'trademark', operation: 'deliver', expectedRevision: 1, delivery: { generationId: 'ip-real-generation' } }, grantIds, actionId: 'deliver-current', expectedOrigin: host.origin,
    });
    const published = await settleTask(host.ledger, host.service, delivered);
    const outputs = (published.result as any).outputs;
    expect(outputs.publication).toMatchObject({
      published: true, generationId: 'ip-real-generation', mode: 'draft', testDraft: false, readyForFinalDelivery: false,
    });
    expect(outputs.recorded.publications).toHaveLength(1);
    expect(outputs.recorded.publication.generationId).toBe('ip-real-generation');
    const zip = unzipSync(await fs.readFile(outputs.publication.archive.path));
    expect(zip['manifest.json']).toBeDefined();
    expect(Object.keys(zip).some((name) => name.endsWith('.docx'))).toBe(true);
    expect(Object.keys(zip).some((name) => name.endsWith('.pdf'))).toBe(true);
  }, 30_000);

  it('runs IP response-delivery receipt and subsequent-notice cycles through real host delivery', async () => {
    const sourcePath = path.join(fixture, 'ip-response-patent-source.txt');
    await fs.writeFile(sourcePath, [
      'TEST-ONLY 权利要求1：一种装置，包括壳体；设置于壳体内的传感器。',
      'TEST-ONLY 权利要求2：根据权利要求1所述的装置，还包括无线模块。',
      'TEST-ONLY 答复底稿、证据和后续通知均来自用户授权材料。',
    ].join('\n'), 'utf8');
    const host = await createPackService(fixture, 'ip-cn', [sourcePath]);
    await host.grantSources('host.material.freeze');
    await host.grantSources('host.image.metadata');
    const grantIds = ['selected-host.material.freeze', 'selected-host.image.metadata'];
    const sources = ['SOURCE-1', 'SOURCE-2'].map((sourceId) => ({ sourceId, path: sourcePath, name: path.basename(sourcePath), mimeType: 'text/plain' }));
    const runStarted = await host.service.run({
      requestId: 'ip-response-run-task', packId: 'ip-cn', executionId: 'ip-cn-run', operation: 'run',
      input: { requestId: 'ip-response-source', sources, engineRequest: { schemaVersion: 1, kind: 'patent', operation: 'run', input: patentProcedureInput() } },
      grantIds, actionId: 'run-patent', expectedOrigin: host.origin,
    });
    const calculated = await settleTask(host.ledger, host.service, runStarted);
    const first = (calculated.result as any).outputs.review;
    const procedure = first.result.procedure;
    const decisions = {
      claimRows: Object.fromEntries(first.result.rows.map((row: any) => [row.id, {
        status: 'confirmed', subjectRevision: row.review.subjectRevision, reviewer: 'TEST-ONLY-HOST-CLAIM',
        note: '仅确认当前来源定位', decidedAt: '2026-02-01T00:00:00Z',
      }])),
      patentProcedure: [
        ...procedure.qaIssues.map((issue: any) => ({
          targetType: 'qa', targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
          decision: 'acknowledge', reviewer: 'TEST-ONLY-HOST-QA', reason: '核对当前来源与边界', decidedAt: '2026-02-01T00:00:00Z',
        })),
        ...procedure.reviewItems.map((item: any) => ({
          targetType: 'analysis', targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
          decision: 'adopt', reviewer: 'TEST-ONLY-HOST-ATTORNEY', reason: '人工采用当前工作底稿', decidedAt: '2026-02-01T00:00:00Z',
        })),
      ],
    };
    const reviewStarted = await host.service.run({
      requestId: 'ip-response-review-task', packId: 'ip-cn', executionId: 'ip-cn-review', operation: 'review', parentTaskId: calculated.id,
      input: { schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: first.revision, decisions },
      grantIds, actionId: 'review-current', expectedOrigin: host.origin,
    });
    const reviewed = await settleTask(host.ledger, host.service, reviewStarted);
    const reviewedPayload = (reviewed.result as any).outputs.reviewed;
    const deliveryStarted = await host.service.run({
      requestId: 'ip-response-delivery-task', packId: 'ip-cn', executionId: 'ip-cn-deliver', operation: 'deliver', parentTaskId: reviewed.id,
      input: {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: reviewedPayload.revision,
        delivery: { generationId: 'ip-response-draft-generation' }, workProduct: { status: 'draft' },
      },
      grantIds, actionId: 'deliver-current', expectedOrigin: host.origin,
    });
    const delivered = await settleTask(host.ledger, host.service, deliveryStarted);
    const deliveredOutputs = (delivered.result as any).outputs;
    expect(deliveredOutputs.publication).toMatchObject({ published: true, generationId: 'ip-response-draft-generation', externalSubmission: false });
    const responseProcedure = deliveredOutputs.document.result.procedure;
    const binding = deliveredOutputs.document.documentModel.responseBinding;
    const receiptStarted = await host.service.run({
      requestId: 'ip-response-receipt-task', packId: 'ip-cn', executionId: 'ip-cn-review', operation: 'review', parentTaskId: delivered.id,
      input: {
        schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: deliveredOutputs.document.revision, decisions: {},
        responseDelivery: {
          kind: 'patent-response-delivery', id: 'ip-response-receipt-1', responseFingerprint: responseProcedure.responseFingerprint,
          contentRevision: responseProcedure.currentReview.revision, generationId: 'ip-response-draft-generation',
          adoptedAmendmentVersionId: binding.adoptedAmendmentVersionId, evidenceSource: 'host',
          receiptReference: 'TEST-ONLY-HOST-EXTERNAL-DELIVERY-EVIDENCE', deliveredAt: '2026-03-01T10:00:00+08:00',
          closesDeadlineIds: ['deadline-1'], note: '只登记宿主提供的外部送达事实，不推断受理或结果。',
        },
      },
      grantIds, actionId: 'record-response-delivery', expectedOrigin: host.origin,
    });
    const receipt = await settleTask(host.ledger, host.service, receiptStarted);
    const receiptPayload = (receipt.result as any).outputs.reviewed;
    expect(receiptPayload.result.procedure.currentResponseDelivery).toMatchObject({
      status: 'matched', receiptId: 'ip-response-receipt-1', generationId: 'ip-response-draft-generation',
      responseFingerprint: binding.responseFingerprint, contentRevision: 1, adoptedAmendmentVersionId: binding.adoptedAmendmentVersionId,
      officialAcceptanceInferred: false, patentabilityInferred: false, validityInferred: false,
      infringementInferred: false, proceduralOutcomeInferred: false, externalSubmissionByPack: false,
    });
    expect(receiptPayload.result.procedure.proceduralDeadlines[0]).toMatchObject({
      responseClosureStatus: 'closed-by-response-delivery', closedByResponseDeliveryId: 'ip-response-receipt-1',
    });

    const noticeStarted = await host.service.run({
      requestId: 'ip-response-notice-task', packId: 'ip-cn', executionId: 'ip-cn-revise', operation: 'revise', parentTaskId: receipt.id,
      input: {
        requestId: 'ip-response-notice-source', sources,
        engineRequest: {
          schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: receiptPayload.revision, input: receiptPayload.input,
          subsequentNotice: {
            id: 'ip-response-notice-2', title: 'TEST-ONLY 后续审查意见通知', receivedAt: '2026-04-01', registeredAt: '2026-04-02T09:00:00+08:00',
            sourceRefs: [{ sourceId: 'SOURCE-1', locator: '后续通知书首页', excerpt: '后续通知来源定位' }],
          },
        },
      },
      grantIds, actionId: 'register-subsequent-notice', expectedOrigin: host.origin,
    });
    const noticed = await settleTask(host.ledger, host.service, noticeStarted);
    const noticePayload = (noticed.result as any).outputs.review;
    expect(noticePayload.result.procedure.currentResponseDelivery).toMatchObject({
      status: 'not-recorded', contentRevision: 2, historicalReceiptIds: ['ip-response-receipt-1'],
    });
    expect(noticePayload.result.procedure.subsequentNotices).toHaveLength(1);
    expect(noticePayload.result.procedure.subsequentNotices[0]).toMatchObject({ id: 'ip-response-notice-2', contentRevision: 2 });
    expect(noticePayload.result.procedure.responseFingerprint).not.toBe(binding.responseFingerprint);

    const nextDeliveryStarted = await host.service.run({
      requestId: 'ip-response-notice-delivery-task', packId: 'ip-cn', executionId: 'ip-cn-deliver', operation: 'deliver', parentTaskId: noticed.id,
      input: {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: noticePayload.revision,
        delivery: { generationId: 'ip-response-notice-draft-generation' }, workProduct: { status: 'draft' },
      },
      grantIds, actionId: 'deliver-current', expectedOrigin: host.origin,
    });
    const nextDelivery = await settleTask(host.ledger, host.service, nextDeliveryStarted);
    const nextOutputs = (nextDelivery.result as any).outputs;
    expect(nextOutputs.publication).toMatchObject({ published: true, generationId: 'ip-response-notice-draft-generation', externalSubmission: false });
    const archive = unzipSync(await fs.readFile(nextOutputs.publication.archive.path));
    const jsonName = Object.keys(archive).find((name) => name.endsWith('.json') && name !== 'manifest.json');
    expect(jsonName).toBeDefined();
    const resultJson = JSON.parse(new TextDecoder().decode(archive[jsonName!]));
    expect(resultJson.result.procedure.subsequentNotices[0].id).toBe('ip-response-notice-2');
    expect(resultJson.result.procedure.responseDeliveries[0].id).toBe('ip-response-receipt-1');
    expect(nextOutputs.document.report.content).toContain('后续通知书首页');
    expect(nextOutputs.document.workbook.sheets.find((sheet: any) => sheet.name === '后续通知')?.rows).toHaveLength(1);
    for (const artifact of nextOutputs.publication.artifacts) {
      const bytes = await fs.readFile(artifact.path);
      expect(artifact.size).toBe(bytes.length);
      expect(artifact.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
  }, 60_000);

  it('runs IP missed-deadline restoration through pending rejection and granted final delivery', async () => {
    const sourcePath = path.join(fixture, 'ip-restoration-patent-source.txt');
    await fs.writeFile(sourcePath, [
      'TEST-ONLY 权利要求1：一种装置，包括壳体；设置于壳体内的传感器。',
      'TEST-ONLY 权利要求2：根据权利要求1所述的装置，还包括无线模块。',
      'TEST-ONLY 恢复权利请求、结果通知书和日期均来自用户授权冻结材料。',
    ].join('\n'), 'utf8');
    const host = await createPackService(fixture, 'ip-cn', [sourcePath]);
    await host.grantSources('host.material.freeze');
    await host.grantSources('host.image.metadata');
    const grantIds = ['selected-host.material.freeze', 'selected-host.image.metadata'];
    const sources = ['SOURCE-1', 'SOURCE-2'].map((sourceId) => ({ sourceId, path: sourcePath, name: path.basename(sourcePath), mimeType: 'text/plain' }));
    const runStarted = await host.service.run({
      requestId: 'ip-restoration-run-task', packId: 'ip-cn', executionId: 'ip-cn-run', operation: 'run',
      input: { requestId: 'ip-restoration-source', sources, engineRequest: { schemaVersion: 1, kind: 'patent', operation: 'run', input: patentRestorationInput('pending') } },
      grantIds, actionId: 'run-patent', expectedOrigin: host.origin,
    });
    const calculated = await settleTask(host.ledger, host.service, runStarted);
    const first = (calculated.result as any).outputs.review;
    const decisionsFor = (payload: any, prefix: string) => ({
      claimRows: Object.fromEntries(payload.result.rows.map((row: any) => [row.id, {
        status: 'confirmed', subjectRevision: row.review.subjectRevision, reviewer: `TEST-ONLY-${prefix}-CLAIM`, note: '仅确认当前来源定位', decidedAt: '2026-02-01T00:00:00Z',
      }])),
      patentProcedure: [
        ...payload.result.procedure.qaIssues.map((issue: any) => ({
          targetType: 'qa', targetId: issue.id, fingerprint: issue.fingerprint, revision: issue.revision,
          decision: 'acknowledge', reviewer: `TEST-ONLY-${prefix}-QA`, reason: '核对当前负面事实、恢复日期与冻结来源', decidedAt: '2026-02-01T00:00:00Z',
        })),
        ...payload.result.procedure.reviewItems.map((item: any) => ({
          targetType: 'analysis', targetId: item.id, fingerprint: item.fingerprint, revision: item.revision,
          decision: 'adopt', reviewer: `TEST-ONLY-${prefix}-ATTORNEY`, reason: '人工采用当前工作底稿', decidedAt: '2026-02-01T00:00:00Z',
        })),
      ],
    });
    const pendingReviewStarted = await host.service.run({
      requestId: 'ip-restoration-pending-review-task', packId: 'ip-cn', executionId: 'ip-cn-review', operation: 'review', parentTaskId: calculated.id,
      input: { schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: first.revision, decisions: decisionsFor(first, 'PENDING') },
      grantIds, actionId: 'review-current', expectedOrigin: host.origin,
    });
    const pendingReviewed = await settleTask(host.ledger, host.service, pendingReviewStarted);
    const pendingPayload = (pendingReviewed.result as any).outputs.reviewed;
    expect(pendingPayload.result.procedure.currentReview.finalDeliveryBlockers).toContain('RESTORATION_NOT_GRANTED:deadline-1');
    const rejectedFinalStarted = await host.service.run({
      requestId: 'ip-restoration-pending-final-task', packId: 'ip-cn', executionId: 'ip-cn-deliver', operation: 'deliver', parentTaskId: pendingReviewed.id,
      input: {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: pendingPayload.revision,
        delivery: { generationId: 'ip-restoration-pending-final-forbidden' }, workProduct: { status: 'final' },
      },
      grantIds, actionId: 'deliver-current', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, rejectedFinalStarted)).rejects.toThrow(/RESTORATION_NOT_GRANTED/);
    await expect(fs.access(path.join(host.outputRoot, 'published', 'ip-restoration-pending-final-forbidden'))).rejects.toMatchObject({ code: 'ENOENT' });

    const grantedInput = structuredClone(pendingPayload.input);
    grantedInput.procedure.proceduralDeadlines[0].restoration = patentRestorationInput('granted').procedure!.proceduralDeadlines[0].restoration;
    const reviseStarted = await host.service.run({
      requestId: 'ip-restoration-granted-revise-task', packId: 'ip-cn', executionId: 'ip-cn-revise', operation: 'revise', parentTaskId: pendingReviewed.id,
      input: {
        requestId: 'ip-restoration-granted-source', sources,
        engineRequest: { schemaVersion: 1, kind: 'patent', operation: 'revise', expectedRevision: pendingPayload.revision, input: grantedInput },
      },
      grantIds, actionId: 'revise-current', expectedOrigin: host.origin,
    });
    const revised = await settleTask(host.ledger, host.service, reviseStarted);
    const revisedPayload = (revised.result as any).outputs.review;
    expect(revisedPayload.result.procedure.proceduralDeadlines[0]).toMatchObject({ status: 'missed', restoration: { outcome: 'granted' } });
    expect(revisedPayload.result.procedure.responseFingerprint).not.toBe(pendingPayload.result.procedure.responseFingerprint);
    const grantedReviewStarted = await host.service.run({
      requestId: 'ip-restoration-granted-review-task', packId: 'ip-cn', executionId: 'ip-cn-review', operation: 'review', parentTaskId: revised.id,
      input: { schemaVersion: 1, kind: 'patent', operation: 'review', expectedRevision: revisedPayload.revision, decisions: decisionsFor(revisedPayload, 'GRANTED') },
      grantIds, actionId: 'review-current', expectedOrigin: host.origin,
    });
    const grantedReviewed = await settleTask(host.ledger, host.service, grantedReviewStarted);
    const grantedPayload = (grantedReviewed.result as any).outputs.reviewed;
    expect(grantedPayload.result.procedure.currentReview.readyForFinalDelivery).toBe(true);
    const deliveryStarted = await host.service.run({
      requestId: 'ip-restoration-granted-delivery-task', packId: 'ip-cn', executionId: 'ip-cn-deliver', operation: 'deliver', parentTaskId: grantedReviewed.id,
      input: {
        schemaVersion: 1, kind: 'patent', operation: 'deliver', expectedRevision: grantedPayload.revision,
        delivery: { generationId: 'ip-restoration-granted-real-final' }, workProduct: { status: 'final' },
      },
      grantIds, actionId: 'deliver-current', expectedOrigin: host.origin,
    });
    const delivered = await settleTask(host.ledger, host.service, deliveryStarted);
    const outputs = (delivered.result as any).outputs;
    expect(outputs.publication).toMatchObject({ published: true, generationId: 'ip-restoration-granted-real-final', mode: 'final', externalSubmission: false });
    expect(outputs.document.result.procedure.proceduralDeadlines[0]).toMatchObject({
      status: 'missed', restoration: { outcome: 'granted' }, responseClosureStatus: 'open',
    });
    expect(outputs.document.workbook.sheets.find((sheet: any) => sheet.name === '权利恢复')?.rows).toHaveLength(1);
    const archive = unzipSync(await fs.readFile(outputs.publication.archive.path));
    const jsonName = Object.keys(archive).find((name) => name.endsWith('.json') && name !== 'manifest.json');
    const resultJson = JSON.parse(new TextDecoder().decode(archive[jsonName!]));
    expect(resultJson.result.procedure.currentReview.readyForFinalDelivery).toBe(true);
    expect(resultJson.result.procedure.currentResponseDelivery.officialAcceptanceInferred).toBe(false);
    for (const artifact of outputs.publication.artifacts) {
      const bytes = await fs.readFile(artifact.path);
      expect(artifact.size).toBe(bytes.length);
      expect(artifact.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
  }, 60_000);

});
