// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts } from "pdf-lib";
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
import { POST_DECISION_SECRETS, postDecisionInput } from "../../professional-packages/lawyer-cn/tests/post-decision-fixtures";
import { legalIntakeDemoDocuments } from "../../professional-packages/lawyer-cn/src/legalIntake/fixtures";
import { synthesizeMatter } from "../../professional-packages/lawyer-cn/src/legalIntake/matterSynthesis";
import type { LegalMatterContext } from "../../professional-packages/lawyer-cn/src/legalIntake/types";
import { projectProfessionalPackTask } from "../../src/features/packs/taskProjection";

describe("real signed lawyer-cn pack through shared task service", () => {
  it('runs lawyer intake preflight without official verification or published artifacts', async () => {
    const sourcePath = path.join(fixture, 'preflight-contract.docx');
    const { plainMarkdownToDocxBuffer } = await import('../utils/markdownExport');
    await fs.writeFile(sourcePath, await plainMarkdownToDocxBuffer([
      '# 设备采购合同', '买方：远山制造有限公司', '卖方：华辰设备有限公司', '合同总价：100000元',
      '质量异议：设备不符合额定功率或连续运行技术标准时，买方应在发现后15日内提出质量异议。',
    ].join('\n')));
    const host = await createPackService(fixture, 'lawyer-cn', [sourcePath]);
    await host.grantSources('documents.parse');
    await host.grantSources('semantic.diff');
    const started = await host.service.run({
      requestId: 'lawyer-preflight-task', packId: 'lawyer-cn', executionId: 'intake-preflight', operation: 'run',
      input: { files: [{ path: sourcePath, name: 'preflight-contract.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }], matterName: '材料预检', searchedAt: 1, revision: 1 },
      grantIds: ['selected-documents.parse', 'selected-semantic.diff'], actionId: 'intake-preflight', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, started);
    const outputs = (completed.result as any).outputs;
    expect(outputs.preflight.preflightOnly).toBe(true);
    expect(outputs.preflight.preflightNotice).toContain('尚未完成官方法条与类案核验');
    expect(outputs.preflight.result.caseLaw.libraryVersion).toBe('unavailable');
    expect(outputs.preflight.result.artifacts).toEqual([]);
    expect(outputs.completed).toBeUndefined();
    await expect(fs.access(path.join(host.outputRoot, 'published'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 30_000);

  it('runs lawyer intake with frozen sources, official template and real artifacts', async () => {
    const sourcePath = path.join(fixture, 'contract.docx');
    const { plainMarkdownToDocxBuffer } = await import('../utils/markdownExport');
    await fs.writeFile(sourcePath, await plainMarkdownToDocxBuffer([
      '# 设备采购合同', '买方：远山制造有限公司', '买方统一社会信用代码：91640000MA76TEST01',
      '买方地址：宁夏银川市金凤区工业园1号', '卖方：华辰设备有限公司', '卖方统一社会信用代码：91320000MA27TEST02',
      '卖方地址：山东省济南市高新区科创路8号', '签订日期：2026年3月1日', '标的物：X-200连续运行环保处理设备2套',
      '合同总价：100000元', '付款方式：合同签订后支付预付款，验收合格后支付验收款。',
      '交付方式：卖方应于2026年3月20日前运送至买方工厂并安装调试。', '验收方式：设备应进行连续运行性能测试并出具双方签署的验收记录。',
      '质量异议：设备不符合额定功率或连续运行技术标准时，买方应在发现后15日内提出质量异议。',
      '违约责任：卖方交付设备不符合约定的，应承担维修、更换、减价或赔偿实际损失等违约责任。',
      '争议解决与管辖：双方因合同发生争议，应依法向有管辖权的人民法院起诉。',
    ].join('\n')));
    const host = await createPackService(fixture, 'lawyer-cn', [sourcePath]);
    await host.grantSources('documents.parse');
    await host.grantSources('semantic.diff');
    const started = await host.service.run({
      requestId: 'lawyer-intake-task', packId: 'lawyer-cn', executionId: 'intake.synthesize', operation: 'run',
      input: { files: [{ path: sourcePath, name: 'contract.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }], matterName: '设备采购争议', searchedAt: 1, revision: 1 },
      grantIds: ['selected-documents.parse', 'selected-semantic.diff'], actionId: 'intake.synthesize', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, started);
    expect(completed.status).toBe('completed');
    const outputs = (completed.result as any).outputs;
    const artifacts = outputs.completed.artifacts;
    expect(artifacts.some((item: any) => item.name === '买卖合同纠纷要素式起诉状.docx')).toBe(true);
    expect(artifacts.some((item: any) => item.name === '诉讼请求计算明细.xlsx')).toBe(true);
    const pleading = unzipSync(await fs.readFile(artifacts.find((item: any) => item.name === '买卖合同纠纷要素式起诉状.docx').path));
    const pleadingXml = new TextDecoder().decode(pleading['word/document.xml']);
    expect(pleadingXml.length).toBeGreaterThan(1000);
    expect(pleadingXml).toContain('远山制造有限公司');
    expect(pleadingXml).toContain('华辰设备有限公司');
    expect(pleadingXml).not.toContain('[[claimantName]]');
    expect(pleadingXml).not.toContain('[[respondentName]]');
  }, 30_000);

  it('generates an official pleading directly from structured matter without source grants', async () => {
    const matter = JSON.parse(JSON.stringify(synthesizeMatter(legalIntakeDemoDocuments(), '结构化案件直接出稿'))) as LegalMatterContext;
    const host = await createPackService(fixture, 'lawyer-cn');
    const generationId = 'lawyer-pleading-direct-draft';
    const input = {
      requestId: 'lawyer-pleading-direct', operation: 'deliver', revision: 1, lineageId: 'lawyer-pleading-direct-lineage', generationId, matter,
      fieldOverrides: [
        { fieldId: 'court', value: '银川市金凤区人民法院', reason: '律师人工核查合同履行地后填写', sourceRefs: [] },
        {
          fieldId: 'claimant-org-type', value: '有限责任公司', reason: '依据原告登记信息补充组织类型',
          sourceRefs: matter.parties.find((party) => party.id === 'buyer')?.name.sourceRefs ?? [],
        },
      ],
    };
    const started = await host.service.run({
      requestId: 'lawyer-pleading-direct-task', packId: 'lawyer-cn', executionId: 'pleading.fill', operation: 'deliver', input,
      grantIds: [], actionId: 'pleading.fill', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, started);
    const outputs = (completed.result as any).outputs;
    expect(outputs.computation.pleading.fields).toHaveLength(60);
    expect(outputs.computation.delivery).toMatchObject({
      generationId, mode: 'draft', testDraft: false, readyForFinalDelivery: false, externalSubmission: false,
      ruleBasis: { kind: 'rule-free-deterministic' },
    });
    expect(outputs.published).toMatchObject({
      published: true, generationId, mode: 'draft', testDraft: false, readyForFinalDelivery: false, externalSubmission: false,
      classification: { ruleBasis: { kind: 'rule-free-deterministic' } },
    });
    expect(outputs.recorded.publications ?? outputs.recorded.result?.publications).toHaveLength(1);
    const projection = projectProfessionalPackTask(completed);
    expect(projection.artifacts.some((artifact) => artifact.name === '买卖合同纠纷要素式起诉状.docx')).toBe(true);
    expect(projection.artifacts.some((artifact) => artifact.name.endsWith('.zip'))).toBe(true);

    const archivePath = outputs.published.archive.path;
    const archive = unzipSync(await fs.readFile(archivePath));
    const documentName = Object.keys(archive).find((name) => name.endsWith('.docx'))!;
    const documentXml = new TextDecoder().decode(unzipSync(archive[documentName] as any)['word/document.xml']);
    expect(documentXml).toContain('远山制造有限公司');
    expect(documentXml).toContain('华辰设备有限公司');
    expect(documentXml).toContain('5000.00');
    expect(documentXml).toContain('有限责任公司');
    expect(documentXml).not.toMatch(/\[\[[A-Za-z]/);
    expect(archive['manifest.json']).toBeDefined();

    const duplicateStarted = await host.service.run({
      requestId: 'lawyer-pleading-direct-duplicate-task', packId: 'lawyer-cn', executionId: 'pleading.fill', operation: 'deliver', parentTaskId: completed.id,
      input, grantIds: [], actionId: 'pleading.fill', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, duplicateStarted)).rejects.toThrow(/generationId/);
  }, 60_000);

  it('uses the current lawyer checkpoint and rejects stale pleading fingerprints before publication', async () => {
    const sourcePath = path.join(fixture, 'pleading-current-contract.docx');
    const { plainMarkdownToDocxBuffer } = await import('../utils/markdownExport');
    await fs.writeFile(sourcePath, await plainMarkdownToDocxBuffer([
      '# 设备采购合同', '买方：远山制造有限公司', '买方统一社会信用代码：91640000MA76TEST01',
      '买方地址：宁夏银川市金凤区工业园1号', '卖方：华辰设备有限公司', '卖方统一社会信用代码：91320000MA27TEST02',
      '卖方地址：山东省济南市高新区科创路8号', '签订日期：2026年3月1日', '标的物：X-200连续运行环保处理设备2套',
      '合同总价：100000元', '付款方式：合同签订后支付预付款，验收合格后支付验收款。',
      '交付方式：卖方应于2026年3月20日前运送至买方工厂并安装调试。',
      '质量异议：设备不符合额定功率或连续运行技术标准时，买方应在发现后15日内提出质量异议。',
      '违约责任：卖方交付设备不符合约定的，应承担维修、更换、减价或赔偿实际损失等违约责任。',
      '争议解决与管辖：双方因合同发生争议，应依法向有管辖权的人民法院起诉。',
    ].join('\n')));
    const host = await createPackService(fixture, 'lawyer-cn', [sourcePath]);
    await host.grantSources('documents.parse');
    await host.grantSources('semantic.diff');
    const intakeStarted = await host.service.run({
      requestId: 'lawyer-pleading-current-intake-task', packId: 'lawyer-cn', executionId: 'intake.synthesize', operation: 'run',
      input: { files: [{ path: sourcePath, name: 'pleading-current-contract.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }], matterName: '当前案件直接出稿', searchedAt: 1, revision: 1 },
      grantIds: ['selected-documents.parse', 'selected-semantic.diff'], actionId: 'intake.synthesize', expectedOrigin: host.origin,
    });
    const intake = await settleTask(host.ledger, host.service, intakeStarted);
    const result = (intake.result as any).outputs.completed.result;
    const generationId = 'lawyer-pleading-current-draft';
    const started = await host.service.run({
      requestId: 'lawyer-pleading-current-task', packId: 'lawyer-cn', executionId: 'pleading.fill', operation: 'deliver', parentTaskId: intake.id,
      input: {
        requestId: 'lawyer-pleading-current', operation: 'deliver', revision: 1, lineageId: result.lineageId,
        expectedSourceFingerprint: result.sourceFingerprint, generationId, result, fieldOverrides: [],
      },
      grantIds: [], actionId: 'pleading.fill', expectedOrigin: host.origin,
    });
    const generated = await settleTask(host.ledger, host.service, started);
    const archivePath = (generated.result as any).outputs.published.archive.path;
    const originalHash = createHash('sha256').update(await fs.readFile(archivePath)).digest('hex');

    const staleGeneration = 'lawyer-pleading-stale-draft';
    const staleStarted = await host.service.run({
      requestId: 'lawyer-pleading-stale-task', packId: 'lawyer-cn', executionId: 'pleading.fill', operation: 'deliver', parentTaskId: generated.id,
      input: {
        requestId: 'lawyer-pleading-stale', operation: 'deliver', revision: 1, lineageId: result.lineageId,
        expectedSourceFingerprint: '0'.repeat(64), generationId: staleGeneration, result, fieldOverrides: [],
      },
      grantIds: [], actionId: 'pleading.fill', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, staleStarted)).rejects.toThrow(/fingerprint|来源案件/);
    expect(createHash('sha256').update(await fs.readFile(archivePath)).digest('hex')).toBe(originalHash);
    await expect(fs.access(path.join(host.outputRoot, 'published', staleGeneration))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.access(path.join(host.outputRoot, 'staging', staleGeneration))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 60_000);

  it('runs lawyer loss-only revision through pleading, workbook and immutable delivery', async () => {
    const sourcePath = path.join(fixture, 'loss-contract.docx');
    const { plainMarkdownToDocxBuffer } = await import('../utils/markdownExport');
    await fs.writeFile(sourcePath, await plainMarkdownToDocxBuffer([
      '# 设备采购合同', '买方：远山制造有限公司', '买方统一社会信用代码：91640000MA76TEST01',
      '买方地址：宁夏银川市金凤区工业园1号', '卖方：华辰设备有限公司', '卖方统一社会信用代码：91320000MA27TEST02',
      '卖方地址：山东省济南市高新区科创路8号', '签订日期：2026年3月1日', '标的物：X-200连续运行环保处理设备2套',
      '合同总价：100000元', '交付方式：卖方应于2026年3月20日前运送至买方工厂并安装调试。',
      '质量异议：设备不符合额定功率或连续运行技术标准时，买方应在发现后15日内提出质量异议。',
      '违约责任：卖方交付设备不符合约定的，应承担维修、更换、减价或赔偿实际损失等违约责任。',
      '争议解决与管辖：双方因合同发生争议，应依法向有管辖权的人民法院起诉。',
    ].join('\n')));
    const host = await createPackService(fixture, 'lawyer-cn', [sourcePath]);
    await host.grantSources('documents.parse');
    await host.grantSources('semantic.diff');
    const grantIds = ['selected-documents.parse', 'selected-semantic.diff'];
    const started = await host.service.run({
      requestId: 'lawyer-loss-intake-task', packId: 'lawyer-cn', executionId: 'intake.synthesize', operation: 'run',
      input: { files: [{ path: sourcePath, name: 'loss-contract.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }], matterName: '非维修损失争议', searchedAt: 1, revision: 1 },
      grantIds, actionId: 'intake.synthesize', expectedOrigin: host.origin,
    });
    const initial = await settleTask(host.ledger, host.service, started);
    const initialOutputs = (initial.result as any).outputs;
    const initialResult = initialOutputs.completed.result;
    const initialHashes = new Map<string, string>();
    for (const artifact of initialOutputs.completed.artifacts) {
      initialHashes.set(artifact.path, createHash('sha256').update(await fs.readFile(artifact.path)).digest('hex'));
    }
    const evidenceId = initialResult.matter.evidence[0]?.id ?? initialResult.matter.sources[0].id;
    const lossClaim = {
      scenarioId: 'conservative', reason: '律师按当前材料证明力选择保守口径',
      input: {
        currency: 'CNY', items: [{
          id: 'lost-profit-e2e', label: '停产损失', kind: 'lost-profit', amount: '10000', evidenceIds: [evidenceId],
          explanation: '按现有材料暂计，仍须核查因果关系', expectedFactor: '0.8', conservativeFactor: '0.25',
        }],
      },
    };
    const reviseStarted = await host.service.run({
      requestId: 'lawyer-loss-revise-task', packId: 'lawyer-cn', executionId: 'intake.revise', operation: 'revise', parentTaskId: initial.id,
      input: { action: 'intake.revise', revision: 2, lossClaim, expectedSourceFingerprint: initialResult.sourceFingerprint },
      grantIds, actionId: 'intake.revise', expectedOrigin: host.origin,
    });
    const revised = await settleTask(host.ledger, host.service, reviseStarted);
    const revisedOutputs = (revised.result as any).outputs;
    const revisedResult = revisedOutputs.completed.result;
    expect(revisedResult.revision).toBe(2);
    expect(revisedResult.matter.lossClaim).toEqual(lossClaim);
    expect(revisedResult.matter.loss.scenarios.map((scenario: any) => scenario.total)).toEqual(['10000.00', '8000.00', '2500.00']);
    expect(revisedResult.pleading.claimedAmount).toBe('2500.00');
    expect(revisedResult.overrides ?? []).toEqual([]);
    const pleadingArtifact = revisedOutputs.completed.artifacts.find((item: any) => item.name === '买卖合同纠纷要素式起诉状.docx');
    const pleading = unzipSync(await fs.readFile(pleadingArtifact.path));
    const pleadingXml = new TextDecoder().decode(pleading['word/document.xml']);
    expect(pleadingXml).toContain('保守情景');
    expect(pleadingXml).toContain('2500.00');
    const workbookArtifact = revisedOutputs.completed.artifacts.find((item: any) => item.name === '诉讼请求计算明细.xlsx');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(workbookArtifact.path);
    const lossSheet = workbook.worksheets.find((sheet) => sheet.getCell('A1').value === '情景');
    expect(lossSheet?.getCell('D7').value).toBe(2500);
    expect(lossSheet?.getCell('E7').value).toBe('是');

    const reviewStarted = await host.service.run({
      requestId: 'lawyer-loss-review-task', packId: 'lawyer-cn', executionId: 'review.apply', operation: 'review', parentTaskId: revised.id,
      input: {
        expectedSourceFingerprint: revisedResult.sourceFingerprint,
        decisions: revisedResult.issues.filter((issue: any) => issue.resolution === 'review' && issue.status === 'pending' && issue.revision === 2).map((issue: any) => ({
          issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
          decision: 'reviewed', reviewer: 'TEST-ONLY-LOSS-LAWYER', reason: '核对当前损失清单、证据和保守情景', decidedAt: 2,
        })),
      },
      grantIds, actionId: 'review.apply', expectedOrigin: host.origin,
    });
    const reviewed = await settleTask(host.ledger, host.service, reviewStarted);
    const reviewedResult = (reviewed.result as any).outputs.committed.result;
    const deliveryStarted = await host.service.run({
      requestId: 'lawyer-loss-delivery-task', packId: 'lawyer-cn', executionId: 'delivery.run', operation: 'deliver', parentTaskId: reviewed.id,
      input: { generationId: 'lawyer-loss-real-draft', mode: 'draft', expectedSourceFingerprint: reviewedResult.sourceFingerprint },
      grantIds, actionId: 'delivery.run', expectedOrigin: host.origin,
    });
    const delivered = await settleTask(host.ledger, host.service, deliveryStarted);
    const deliveryOutputs = (delivered.result as any).outputs;
    expect(deliveryOutputs.published).toMatchObject({ published: true, mode: 'draft', externalSubmission: false });
    const archive = unzipSync(await fs.readFile(deliveryOutputs.published.archive.path));
    const manifest = JSON.parse(new TextDecoder().decode(archive['manifest.json']));
    expect(manifest).toMatchObject({ generationId: deliveryOutputs.published.generationId, lossScenarioId: 'conservative', claimedAmount: '2500.00', lossCurrency: 'CNY', mode: 'draft' });
    expect(manifest.warnings.join('\n')).toContain('不代表法院支持金额或已递交');
    for (const [artifactPath, hash] of initialHashes) {
      expect(createHash('sha256').update(await fs.readFile(artifactPath)).digest('hex')).toBe(hash);
    }
  }, 60_000);

  it('runs lawyer contract dispositions from real DOCX sources through immutable final artifacts', async () => {
    const { plainMarkdownToDocxBuffer } = await import('../utils/markdownExport');
    const leftPath = path.join(fixture, 'contract-disposition-left.docx');
    const rightPath = path.join(fixture, 'contract-disposition-right.docx');
    const lines = [
      '设备采购合同', '买方：远山制造有限公司', '卖方：华辰设备有限公司',
      '交付方式：卖方应于2026年3月20日前交付并安装调试。',
      '验收方式：HOST-CONTRACT-ORIGINAL-SECRET连续运行测试后由双方验收。',
      '质量异议：买方应在发现质量问题后15日内提出。',
      '付款方式：合同签订后支付预付款，验收后支付尾款。',
      '违约责任：违约方应赔偿实际损失。',
      '解除合同：符合约定解除条件时可以解除。',
      '争议解决与管辖：向有管辖权的人民法院起诉。',
    ];
    await fs.writeFile(leftPath, await plainMarkdownToDocxBuffer(lines.join('\n')));
    await fs.writeFile(rightPath, await plainMarkdownToDocxBuffer(lines.map((line) => line.includes('HOST-CONTRACT-ORIGINAL-SECRET') ? '验收方式：HOST-CONTRACT-RIGHT-VERSION分阶段验收。' : line).join('\n')));
    const host = await createPackService(fixture, 'lawyer-cn', [leftPath, rightPath]);
    await host.grantSources('documents.parse');
    await host.grantSources('semantic.diff');
    const grantIds = ['selected-documents.parse', 'selected-semantic.diff'];
    const started = await host.service.run({
      requestId: 'lawyer-contract-disposition-run', packId: 'lawyer-cn', executionId: 'contract-disposition.run', operation: 'run',
      input: { leftPath, rightPath, contractSide: 'left', playbookId: 'equipment-sale', lineageId: 'host-contract-disposition', revision: 1 },
      grantIds, actionId: 'contract-disposition.run', expectedOrigin: host.origin,
    });
    const calculated = await settleTask(host.ledger, host.service, started);
    const runOutputs = (calculated.result as any).outputs;
    const runResult = runOutputs.computation.result;
    const runWorkbench = runOutputs.computation.workbench;
    expect(runResult.summary).toMatchObject({ total: 7, pending: 7, sourceComplete: true, coverage: 'current-structured-clauses-only' });
    expect(runWorkbench.items).toHaveLength(7);
    expect(JSON.stringify(runResult)).not.toContain('HOST-CONTRACT-ORIGINAL-SECRET');
    expect(JSON.stringify(runWorkbench)).toContain('HOST-CONTRACT-ORIGINAL-SECRET');

    const draftStart = await host.service.run({
      requestId: 'lawyer-contract-disposition-draft', packId: 'lawyer-cn', executionId: 'contract-disposition.deliver', operation: 'deliver', parentTaskId: calculated.id,
      input: { generationId: 'lawyer-contract-disposition-draft', mode: 'draft', expectedSourceFingerprint: runResult.sourceFingerprint },
      grantIds, actionId: 'contract-disposition.deliver', expectedOrigin: host.origin,
    });
    const draft = await settleTask(host.ledger, host.service, draftStart);
    const draftOutputs = (draft.result as any).outputs;
    expect(draftOutputs.published).toMatchObject({ mode: 'draft', testDraft: false, readyForFinalDelivery: false, externalSubmission: false });
    const draftPaths = [draftOutputs.published.archive.path, ...draftOutputs.published.artifacts.map((artifact: any) => artifact.path)];
    const draftHashes = await Promise.all([...new Set<string>(draftPaths)].map(async (artifactPath) => [artifactPath, createHash('sha256').update(await fs.readFile(artifactPath)).digest('hex')] as const));

    const operations = ['accept', 'amend', 'remove', 'supplement', 'defer'] as const;
    const revisedStart = await host.service.run({
      requestId: 'lawyer-contract-disposition-revise-2', packId: 'lawyer-cn', executionId: 'contract-disposition.revise', operation: 'revise', parentTaskId: calculated.id,
      input: {
        revision: 2, expectedSourceFingerprint: runResult.sourceFingerprint,
        changes: runWorkbench.items.map((item: any, index: number) => {
          const operation = operations[index] ?? 'accept';
          return {
            itemId: item.itemId, operation,
            ...(operation === 'amend' || operation === 'supplement' ? { amendedText: `HOST-LAWYER-AMENDED-${index}` } : {}),
            reason: operation === 'accept' ? '' : `HOST-LAWYER-INTERNAL-REASON-${index}`,
            changedBy: 'HOST-LAWYER-SECRET', changedAt: 10,
          };
        }),
      },
      grantIds, actionId: 'contract-disposition.revise', expectedOrigin: host.origin,
    });
    const revised = await settleTask(host.ledger, host.service, revisedStart);
    const revisedResult = (revised.result as any).outputs.computation.result;
    expect(revisedResult.summary).toMatchObject({ accept: 3, amend: 1, remove: 1, supplement: 1, defer: 1, pending: 0 });
    const reviewAll = async (parent: any, result: any, requestId: string) => {
      const reviewStart = await host.service.run({
        requestId, packId: 'lawyer-cn', executionId: 'contract-disposition.review', operation: 'review', parentTaskId: parent.id,
        input: {
          expectedSourceFingerprint: result.sourceFingerprint,
          decisions: result.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any) => ({
            issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
            decision: 'reviewed', reviewer: 'HOST-REVIEWER-SECRET', reason: 'HOST-REVIEW-REASON-SECRET', decidedAt: 20,
          })),
        },
        grantIds, actionId: 'contract-disposition.review', expectedOrigin: host.origin,
      });
      return settleTask(host.ledger, host.service, reviewStart);
    };
    const reviewedDeferred = await reviewAll(revised, revisedResult, 'lawyer-contract-disposition-review-2');
    const deferredResult = (reviewedDeferred.result as any).outputs.computation.result;
    expect(deferredResult.reviewSummary.readyForFinalDelivery).toBe(false);
    const blockedStart = await host.service.run({
      requestId: 'lawyer-contract-disposition-defer-final', packId: 'lawyer-cn', executionId: 'contract-disposition.deliver', operation: 'deliver', parentTaskId: reviewedDeferred.id,
      input: { generationId: 'lawyer-contract-disposition-defer-final', mode: 'final', expectedSourceFingerprint: deferredResult.sourceFingerprint },
      grantIds, actionId: 'contract-disposition.deliver', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, blockedStart)).rejects.toThrow('无暂缓');
    const blocked = host.ledger.task(blockedStart.id);
    expect(blocked.status).toBe('failed');
    expect((blocked.checkpoint as any)?.stepOutputs?.['render-contract-disposition-document']).toBeUndefined();
    expect((blocked.result as any)?.outputs?.published).toBeUndefined();

    const deferredItem = (reviewedDeferred.result as any).outputs.computation.workbench.items.find((item: any) => item.decision?.operation === 'defer');
    const finalRevisionStart = await host.service.run({
      requestId: 'lawyer-contract-disposition-revise-3', packId: 'lawyer-cn', executionId: 'contract-disposition.revise', operation: 'revise', parentTaskId: reviewedDeferred.id,
      input: {
        revision: 3, expectedSourceFingerprint: deferredResult.sourceFingerprint,
        changes: [{ itemId: deferredItem.itemId, operation: 'accept', reason: '补充材料完成后接受', changedBy: 'HOST-LAWYER-SECRET', changedAt: 30 }],
      },
      grantIds, actionId: 'contract-disposition.revise', expectedOrigin: host.origin,
    });
    const finalRevision = await settleTask(host.ledger, host.service, finalRevisionStart);
    const finalRevisionOutputs = (finalRevision.result as any).outputs.computation;
    expect(finalRevisionOutputs.invalidatedReviewCount).toBeGreaterThan(0);
    expect(finalRevisionOutputs.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect((finalRevision.checkpoint as any).stepOutputs?.['contract-disposition.revise']?.checkpoint?.contractDispositionRevisionHistory?.at(-1).changes[0].previousValue.operation).toBe('defer');
    const reviewedFinal = await reviewAll(finalRevision, finalRevisionOutputs.result, 'lawyer-contract-disposition-review-3');
    const finalResult = (reviewedFinal.result as any).outputs.computation.result;
    expect(finalResult.reviewSummary.readyForFinalDelivery).toBe(true);

    const finalStart = await host.service.run({
      requestId: 'lawyer-contract-disposition-final', packId: 'lawyer-cn', executionId: 'contract-disposition.deliver', operation: 'deliver', parentTaskId: reviewedFinal.id,
      input: { generationId: 'lawyer-contract-disposition-final', mode: 'final', expectedSourceFingerprint: finalResult.sourceFingerprint },
      grantIds, actionId: 'contract-disposition.deliver', expectedOrigin: host.origin,
    });
    const delivered = await settleTask(host.ledger, host.service, finalStart);
    const outputs = (delivered.result as any).outputs;
    expect(outputs.published).toMatchObject({ published: true, generationId: 'lawyer-contract-disposition-final', mode: 'final', testDraft: false, readyForFinalDelivery: true, externalSubmission: false });
    expect(outputs.recorded.publication).toMatchObject({ generationId: 'lawyer-contract-disposition-final', revision: 3, mode: 'final', externalSubmission: false });
    const archive = unzipSync(await fs.readFile(outputs.published.archive.path));
    for (const name of ['律师逐项合同处置工作底稿.docx', '律师逐项合同处置工作底稿.pdf', '律师逐项合同处置工作底稿.xlsx', 'run.json', 'manifest.json']) expect(archive[name]).toBeDefined();
    const documentXml = new TextDecoder().decode(unzipSync(archive['律师逐项合同处置工作底稿.docx'])['word/document.xml']);
    expect(documentXml).toContain('HOST-CONTRACT-ORIGINAL-SECRET');
    expect(documentXml).toContain('HOST-LAWYER-AMENDED-1');
    expect(documentXml).toContain('HOST-LAWYER-INTERNAL-REASON-1');
    const pdf = await PDFDocument.load(archive['律师逐项合同处置工作底稿.pdf']);
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    const workbook = new ExcelJS.Workbook();
    const workbookPath = path.join(fixture, 'verify-contract-disposition.xlsx');
    await fs.writeFile(workbookPath, archive['律师逐项合同处置工作底稿.xlsx']);
    await workbook.xlsx.readFile(workbookPath);
    const sheet = workbook.getWorksheet('逐项处置')!;
    expect(sheet.rowCount).toBe(8);
    expect(sheet.getRow(2).getCell(9).value).toBe('3');
    expect(sheet.getRow(3).getCell(5).value).toBe('amend');
    expect(sheet.getRow(3).getCell(6).value).toBe('HOST-LAWYER-AMENDED-1');
    const publicProjection = `${new TextDecoder().decode(archive['run.json'])}${new TextDecoder().decode(archive['manifest.json'])}${JSON.stringify(outputs.recorded.result)}`;
    for (const secret of ['HOST-CONTRACT-ORIGINAL-SECRET', 'HOST-LAWYER-INTERNAL-REASON', 'HOST-REVIEWER-SECRET', 'HOST-REVIEW-REASON-SECRET']) expect(publicProjection).not.toContain(secret);
    const manifest = JSON.parse(new TextDecoder().decode(archive['manifest.json']));
    expect(manifest).toMatchObject({ generationId: 'lawyer-contract-disposition-final', revision: 3, resultFingerprint: finalResult.resultFingerprint, coverage: 'current-structured-clauses-only', externalSubmission: false, effectiveContractGenerated: false });
    expect(manifest.artifacts).toHaveLength(4);
    for (const artifact of manifest.artifacts) expect(createHash('sha256').update(archive[artifact.name]).digest('hex')).toBe(artifact.sha256);
    for (const [artifactPath, hash] of draftHashes) expect(createHash('sha256').update(await fs.readFile(artifactPath)).digest('hex')).toBe(hash);
  }, 90_000);

  it('publishes minimized lawyer post-decision artifacts and separately authorized sensitive detail', async () => {
    const host = await createPackService(fixture, 'lawyer-cn');
    const started = await host.service.run({
      requestId: 'lawyer-post-decision-run-task', packId: 'lawyer-cn', executionId: 'post-decision.reconcile', operation: 'run',
      input: { postDecision: postDecisionInput(), lineageId: 'host-post-decision', revision: 1 },
      actionId: 'post-decision.reconcile', expectedOrigin: host.origin,
    });
    const calculated = await settleTask(host.ledger, host.service, started);
    const runResult = (calculated.result as any).outputs.computation.result;
    expect(runResult.summary).toMatchObject({ conserved: true, recoveryStatus: 'recovered', performedNonMoneyCount: 1 });
    for (const secret of POST_DECISION_SECRETS) expect(JSON.stringify(calculated.result)).not.toContain(secret);

    const reviewedStart = await host.service.run({
      requestId: 'lawyer-post-decision-review-task', packId: 'lawyer-cn', executionId: 'post-decision.review', operation: 'review', parentTaskId: calculated.id,
      input: {
        expectedSourceFingerprint: runResult.sourceFingerprint,
        decisions: runResult.issues.filter((issue: any) => issue.status === 'pending').map((issue: any) => ({
          issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
          decision: 'reviewed', reviewer: 'HOST-POST-DECISION-REVIEWER-SECRET', reason: 'HOST-POST-DECISION-REVIEW-SECRET', decidedAt: 10,
        })),
      },
      actionId: 'post-decision.review', expectedOrigin: host.origin,
    });
    const reviewed = await settleTask(host.ledger, host.service, reviewedStart);
    const reviewedResult = (reviewed.result as any).outputs.computation.result;
    expect(reviewedResult.reviewSummary.readyForFinalDelivery).toBe(true);

    const deliveredStart = await host.service.run({
      requestId: 'lawyer-post-decision-delivery-task', packId: 'lawyer-cn', executionId: 'post-decision.delivery', operation: 'deliver', parentTaskId: reviewed.id,
      input: { generationId: 'lawyer-post-decision-final', mode: 'final', expectedSourceFingerprint: reviewedResult.sourceFingerprint },
      actionId: 'post-decision.delivery', expectedOrigin: host.origin,
    });
    const delivered = await settleTask(host.ledger, host.service, deliveredStart);
    const outputs = (delivered.result as any).outputs;
    expect(outputs.published).toMatchObject({ published: true, generationId: 'lawyer-post-decision-final', mode: 'final', testDraft: false, externalSubmission: false });
    expect(outputs.recorded.publication).toMatchObject({ generationId: 'lawyer-post-decision-final', scope: 'ordinary', externalSubmission: false });
    const ordinaryZip = unzipSync(await fs.readFile(outputs.published.archive.path));
    expect(ordinaryZip['判后义务与履行回收工作底稿.docx']).toBeDefined();
    expect(ordinaryZip['判后义务与履行回收工作底稿.pdf']).toBeDefined();
    expect(ordinaryZip['判后义务与履行回收聚合.xlsx']).toBeDefined();
    const ordinaryProjection = `${new TextDecoder().decode(ordinaryZip['post-decision.json'])}${new TextDecoder().decode(ordinaryZip['manifest.json'])}${JSON.stringify(delivered.result)}`;
    for (const secret of [...POST_DECISION_SECRETS, 'HOST-POST-DECISION-REVIEWER-SECRET', 'HOST-POST-DECISION-REVIEW-SECRET']) {
      expect(ordinaryProjection).not.toContain(secret);
    }

    const sensitiveStart = await host.service.run({
      requestId: 'lawyer-post-decision-sensitive-task', packId: 'lawyer-cn', executionId: 'post-decision.sensitive-detail', operation: 'deliver', parentTaskId: delivered.id,
      input: {
        generationId: 'lawyer-post-decision-sensitive', expectedSourceFingerprint: reviewedResult.sourceFingerprint,
        sensitiveDetailAuthorization: {
          approved: true, authorizationId: 'HOST-POST-DECISION-AUTH', authorizedBy: 'HOST-PRIVACY-OFFICER', authorizedAt: 20,
          sourceFingerprint: reviewedResult.sourceFingerprint, revision: 1,
        },
      },
      actionId: 'post-decision.sensitive-detail', expectedOrigin: host.origin,
    });
    const sensitive = await settleTask(host.ledger, host.service, sensitiveStart);
    const sensitiveOutputs = (sensitive.result as any).outputs;
    expect(sensitiveOutputs['published-sensitive']).toMatchObject({ published: true, generationId: 'lawyer-post-decision-sensitive', mode: 'draft', externalSubmission: false });
    expect(sensitiveOutputs['recorded-sensitive'].publication).toMatchObject({ generationId: 'lawyer-post-decision-sensitive', scope: 'sensitive-detail', externalSubmission: false });
    const sensitiveZip = unzipSync(await fs.readFile(sensitiveOutputs['published-sensitive'].archive.path));
    const sensitivePayload = new TextDecoder().decode(sensitiveZip['post-decision-sensitive.json']);
    expect(sensitivePayload).toContain('CASE-NUMBER-SECRET');
    expect(sensitivePayload).toContain('BANK-REFERENCE-SECRET');
    expect(new TextDecoder().decode(ordinaryZip['post-decision.json'])).not.toContain('CASE-NUMBER-SECRET');
  }, 60_000);

});
