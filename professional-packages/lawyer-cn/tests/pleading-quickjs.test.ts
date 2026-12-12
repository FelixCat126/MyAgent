import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, type QuickJSContext } from 'quickjs-emscripten';
import { legalIntakeDemoDocuments } from '../src/legalIntake/fixtures';
import { synthesizeMatter } from '../src/legalIntake/matterSynthesis';

let code = '';
beforeAll(async () => { code = await fs.readFile(fileURLToPath(new URL('../runtime/engine.js', import.meta.url)), 'utf8'); });

function unwrap(context: QuickJSContext, result: ReturnType<QuickJSContext['evalCode']>) {
  if (result.error) {
    const error = context.dump(result.error);
    result.error.dispose();
    throw new Error(typeof error === 'string' ? error : JSON.stringify(error));
  }
  return result.value;
}

async function invoke(input: Record<string, unknown>, checkpoint?: unknown): Promise<any> {
  const quickJS = await newQuickJSWASMModule();
  const runtime = quickJS.newRuntime();
  const context = runtime.newContext();
  try {
    runtime.setMemoryLimit(64 * 1024 * 1024);
    const deadline = Date.now() + 30_000;
    runtime.setInterruptHandler(() => Date.now() > deadline);
    unwrap(context, context.evalCode(code, 'runtime/engine.js')).dispose();
    const inputJson = JSON.stringify(JSON.stringify(input));
    const checkpointJson = checkpoint === undefined ? 'undefined' : JSON.stringify(JSON.stringify(checkpoint));
    const expression = `JSON.stringify(globalThis.run(JSON.parse(${inputJson}), ${checkpointJson === 'undefined' ? 'undefined' : `JSON.parse(${checkpointJson})`}))`;
    const handle = unwrap(context, context.evalCode(expression, 'pleading-invoke.js'));
    const serialized = context.getString(handle);
    handle.dispose();
    return JSON.parse(serialized);
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

function matterFixture() {
  return synthesizeMatter(legalIntakeDemoDocuments(), 'QuickJS 要素式起诉状');
}

function receipt(filled: any, artifacts: unknown[]) {
  const delivery = filled.output.delivery;
  return {
    action: 'pleading.record-publication',
    published: true,
    externalSubmission: false,
    generationId: delivery.generationId,
    sourceFingerprint: filled.output.sourceFingerprint,
    revision: delivery.revision,
    mode: delivery.mode,
    testDraft: delivery.testDraft,
    readyForFinalDelivery: delivery.readyForFinalDelivery,
    scope: delivery.scope,
    ruleBasis: delivery.ruleBasis,
    classification: delivery.classification,
    artifacts,
  };
}

function actualArtifacts(filled: any) {
  const delivery = filled.output.delivery;
  return [...delivery.archive.entries.map((entry: any) => entry.name), delivery.archive.manifest.name, delivery.archive.name]
    .map((name) => ({ name, path: `/published/${name}`, type: 'application/octet-stream', size: 10, sha256: 'a'.repeat(64) }));
}

describe('built lawyer-cn element pleading QuickJS lifecycle', () => {
  it('accepts deterministic structured matter and keeps the official draft boundaries', async () => {
    const matter = matterFixture();
    const input = { action: 'pleading.fill', matter, generationId: 'qjs-pleading-direct', lineageId: 'qjs-pleading', revision: 1 };
    const [first, second] = [await invoke(input), await invoke(input)];
    expect(first).toEqual(second);
    expect(first.output.pleading.fields).toHaveLength(60);
    expect(first.output.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(first.output.templateData.claimantName).toBe('远山制造有限公司');
    expect(first.output.artifactRequests).toHaveLength(1);
    expect(first.output.artifactRequests[0]).toMatchObject({ id: 'element-pleading-docx', renderer: 'official-docx-template', templateData: first.output.templateData });
    expect(first.output.delivery).toMatchObject({
      generationId: 'qjs-pleading-direct', mode: 'draft', testDraft: false, readyForFinalDelivery: false,
      scope: 'ordinary', externalSubmission: false, ruleBasis: { kind: 'rule-free-deterministic' },
    });
    expect(first.output.delivery.archive.name).toBe('买卖合同纠纷要素式起诉状-qjs-pleading-direct.zip');
    expect(first.output.delivery.archive.manifest.name).toBe('manifest.json');
    expect(first.output.delivery.archive.entries[0]).toMatchObject({ kind: 'artifact-step', stepId: 'documents-render', path: 'artifact', name: '买卖合同纠纷要素式起诉状.docx' });
    expect(first.output.delivery.archive.entries[1]).toMatchObject({ kind: 'inline-json', name: 'field-sources-qa.json' });
    const fields = Object.fromEntries(first.output.pleading.fields.map((field: any) => [field.id, field]));
    expect(fields.court.status).toBe('missing');
    expect(fields['performance-remedy'].status).toBe('missing');
    expect(fields['mediation-preference'].status).toBe('missing');
    expect(fields['signature-name'].status).toBe('missing');
    const legacy = await invoke({ action: 'pleading.fill', matter });
    expect(legacy.output.templateResourcePath).toBe('resources/legal-forms/sale-contract/complaint-template.docx');
    expect(legacy.output.delivery.generationId).toMatch(/^pleading-[a-f0-9]{24}$/);
    await expect(invoke({ action: 'pleading.fill', matter, documents: legalIntakeDemoDocuments() })).rejects.toThrow('来源互斥');
    await expect(invoke({ action: 'pleading.fill', matter: { ...matter, causeOfAction: 'unknown' } })).rejects.toThrow('仅支持');
  }, 60_000);

  it('binds current intake results and fixed-label document synthesis to fresh fingerprints', async () => {
    const intake = await invoke({ action: 'intake.synthesize', documents: legalIntakeDemoDocuments(), lineageId: 'qjs-current', revision: 1 });
    const current = await invoke({
      action: 'pleading.fill', result: intake.output.result,
      expectedSourceFingerprint: intake.output.result.sourceFingerprint, generationId: 'qjs-current-result',
    });
    expect(current.output.sourceFingerprint).toBe(intake.output.result.sourceFingerprint);
    expect(current.checkpoint.result.fieldOverrides).toBeUndefined();
    await expect(invoke({
      action: 'pleading.fill', result: intake.output.result,
      expectedSourceFingerprint: '0'.repeat(64), generationId: 'qjs-stale-result',
    })).rejects.toThrow('已变化');
    const fromDocuments = await invoke({
      action: 'pleading.fill', documents: legalIntakeDemoDocuments(), matterName: '固定标签文本兼容',
      generationId: 'qjs-from-documents', lineageId: 'qjs-documents', revision: 1,
    });
    expect(fromDocuments.output.templateData.claimantName).toBe('远山制造有限公司');
    expect(fromDocuments.output.templateData.respondentName).toBe('华辰设备有限公司');
    expect(fromDocuments.output.artifactRequests).toHaveLength(1);
  }, 60_000);

  it('applies restricted overrides consistently and prevents generation reuse', async () => {
    const matter = matterFixture();
    const sourceRef = { documentId: 'source-contract-1-contract01', path: '/frozen/contract.txt', locator: '买方联系电话', excerpt: '买方联系电话：0951-6000001' };
    const filled = await invoke({
      action: 'pleading.fill', matter, generationId: 'qjs-override',
      fieldOverrides: [
        { fieldId: 'court', value: '银川市金凤区人民法院', reason: '律师依据管辖材料确认', status: 'filled', sourceRefs: [] },
        { fieldId: 'claimant-contact', value: '0951-6000099', reason: '依据已冻结合同复核', status: 'filled', sourceRefs: [sourceRef] },
      ],
    });
    expect(filled.output.templateData.court).toBe('银川市金凤区人民法院');
    expect(filled.output.templateData.claimantContact).toBe('0951-6000099');
    expect(filled.output.fieldOverrides).toEqual([
      expect.objectContaining({ fieldId: 'court', previousValue: '【待核查管辖法院】', reason: '律师依据管辖材料确认', status: 'filled', sourceRefs: [] }),
      expect.objectContaining({ fieldId: 'claimant-contact', previousValue: '0951-6000001', reason: '依据已冻结合同复核', status: 'filled', sourceRefs: [sourceRef] }),
    ]);
    expect(filled.output.pleading.issues.filter((issue: any) => ['court', 'claimant-contact'].includes(issue.fieldId) && issue.code === 'source-missing')).toEqual([]);
    expect(filled.output.delivery.archive.entries[1].content.sourceFingerprint).toBe(filled.output.sourceFingerprint);
    expect(filled.checkpoint.fieldOverrides).toEqual(filled.output.fieldOverrides);
    await expect(invoke({ action: 'pleading.fill', generationId: 'qjs-override' }, filled.checkpoint)).rejects.toThrow('generationId 已使用');
    await expect(invoke({
      action: 'pleading.fill', matter, generationId: 'qjs-duplicate-field',
      fieldOverrides: [{ fieldId: 'court', value: '甲法院', reason: '一' }, { fieldId: 'court', value: '乙法院', reason: '二' }],
    })).rejects.toThrow('不可重复');
    await expect(invoke({
      action: 'pleading.fill', matter, generationId: 'qjs-unsourced-claim',
      fieldOverrides: [{ fieldId: 'performance-remedy', value: '请求解除合同', reason: '律师确认', status: 'filled' }],
    })).rejects.toThrow('不能标为 filled');
    await expect(invoke({
      action: 'pleading.fill', matter, generationId: 'qjs-unknown-field',
      fieldOverrides: [{ fieldId: 'not-in-official-60', value: '无效', reason: '无效字段' }],
    })).rejects.toThrow('不存在');
  }, 60_000);

  it('records only exact publication receipts and appends immutable history', async () => {
    const filled = await invoke({ action: 'pleading.fill', matter: matterFixture(), generationId: 'qjs-publication' });
    const artifacts = actualArtifacts(filled);
    expect(artifacts.map((artifact: any) => artifact.name)).toEqual([
      '买卖合同纠纷要素式起诉状.docx', 'field-sources-qa.json', 'manifest.json', '买卖合同纠纷要素式起诉状-qjs-publication.zip',
    ]);
    await expect(invoke(receipt(filled, artifacts.slice(1)), filled.checkpoint)).rejects.toThrow('缺少计划成果');
    await expect(invoke({ ...receipt(filled, artifacts), sourceFingerprint: '0'.repeat(64) }, filled.checkpoint)).rejects.toThrow('不一致');
    const hostReceipt: Record<string, unknown> = receipt(filled, artifacts);
    delete hostReceipt.sourceFingerprint;
    delete hostReceipt.revision;
    const recorded = await invoke({
      ...hostReceipt,
      archive: { name: filled.output.delivery.archive.name },
      publicationContext: { executionId: 'qjs-real-host-publish', publishedAt: 123 },
    }, filled.checkpoint);
    expect(recorded.output.publication).toMatchObject({
      published: true, generationId: 'qjs-publication', sourceFingerprint: filled.output.sourceFingerprint,
      revision: 1, mode: 'draft', testDraft: false, readyForFinalDelivery: false, externalSubmission: false,
    });
    expect(recorded.output.publication.artifacts).toHaveLength(4);
    expect(recorded.checkpoint.publications).toHaveLength(1);
    await expect(invoke(receipt(filled, artifacts), recorded.checkpoint)).rejects.toThrow('已存在于历史成果');
    const next = await invoke({ action: 'pleading.fill', generationId: 'qjs-publication-next' }, recorded.checkpoint);
    expect(next.checkpoint.publications).toEqual(recorded.checkpoint.publications);
    expect(next.checkpoint.deliveryPreparations).toHaveLength(2);
    expect(next.output.delivery.generationId).toBe('qjs-publication-next');
  }, 60_000);
});
