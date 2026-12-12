// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { unzipSync } from 'fflate';
import type { ProfessionalPackOrigin } from '../../src/features/packs/types';
import type { RolePackPermission } from '../../src/features/rolePacks/types';
import type { PackCapabilityInvocation } from '../pack-execution';
import { CapabilityBroker, HostCapabilityRegistry, InMemoryCapabilityGrantStore } from '../pack-host';
import { BrokeredPackCapabilityAdapter } from './index';
import { LEGAL_PACK_CAPABILITY_ADAPTER_IDS, registerLegalPackCapabilityAdapters } from './legal';
import { plainMarkdownToDocxBuffer } from '../utils/markdownExport';
import { fingerprintLegalIntakeResult } from '../../src/features/legalDelivery/fingerprint';

vi.mock('../ipc/evidenceRepository', () => ({ registerEvidenceArtifactNow: vi.fn() }));
const npcMock = vi.hoisted(() => ({ fetchNpcAuthority: vi.fn() }));
const browserMock = vi.hoisted(() => ({ capture: vi.fn() }));
const fetchMock = vi.hoisted(() => ({ impl: vi.fn() }));
const semanticMock = vi.hoisted(() => ({ compare: vi.fn(async () => ({ changes: [], incomplete: false })) }));
vi.mock('../utils/npcAuthority', () => ({ fetchNpcAuthority: npcMock.fetchNpcAuthority }));
vi.mock('../ipc/documentAnalysisWorker', () => ({ compareSemanticDocumentsInWorker: semanticMock.compare }));
vi.mock('../ipc/researchBrowser', () => ({
  ResearchBrowserSession: class {
    constructor(private readonly directory: string) {}
    async capture(seed: unknown, prefix: string, signal: AbortSignal) { return browserMock.capture(this.directory, seed, prefix, signal); }
    async close() {}
  },
}));

vi.mock('../utils/documentBuffer', () => ({
  documentBuffer: async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([595.28, 841.89]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    page.drawText('Host rendered legal reading copy', { x: 36, y: 780, size: 12, font });
    return Buffer.from(await pdf.save());
  },
}));

let fixture = '';
let output = '';
let broker: BrokeredPackCapabilityAdapter;
let grants: InMemoryCapabilityGrantStore;
const origin: ProfessionalPackOrigin = { packId: 'lawyer-cn', version: '1.8.0', releaseDigest: 'b'.repeat(64), checkpointVersion: 1 };

beforeEach(async () => {
  npcMock.fetchNpcAuthority.mockReset();
  browserMock.capture.mockReset();
  fetchMock.impl.mockReset();
  semanticMock.compare.mockClear();
  fixture = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-legal-adapter-')));
  output = path.join(fixture, 'output');
  await fs.mkdir(output, { recursive: true });
  const registry = new HostCapabilityRegistry();
  registerLegalPackCapabilityAdapters(registry, {
    readReleaseFile: async (_origin, resourcePath) => fs.readFile(path.join(process.cwd(), 'professional-packages', 'lawyer-cn', resourcePath)),
    fetchImpl: fetchMock.impl as unknown as typeof fetch,
  });
  grants = new InMemoryCapabilityGrantStore();
  const activePermissions: RolePackPermission[] = ['files.read', 'files.write', 'network.read', 'models.invoke', 'tools.invoke', 'documents.write'];
  for (const capabilityId of LEGAL_PACK_CAPABILITY_ADAPTER_IDS) {
    await grants.grant({ id: `grant-${capabilityId}`, packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId, createdAt: 1, outputRoot: output, hosts: ['flk.npc.gov.cn', 'court.gov.cn', 'www.court.gov.cn'] });
  }
  broker = new BrokeredPackCapabilityAdapter(new CapabilityBroker({
    registry, grants, checkPackEntitlement: async () => true,
    getActiveRelease: async () => ({ releaseDigest: origin.releaseDigest, declaredPermissions: activePermissions, grantedPermissions: activePermissions }),
  }));
});

afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

function invoke(
  capabilityId: string,
  input: any,
  stepOutputs: PackCapabilityInvocation['stepOutputs'] = {},
  stepId = capabilityId,
  signal = new AbortController().signal,
  engineCheckpoint?: unknown,
  declarationId = 'intake.synthesize',
) {
  return broker.execute({
    origin, executionId: 'legal-execution', declarationId, stepId, operation: 'run',
    call: { capabilityId, apiVersion: '1.0.0', input }, idempotencyKey: `legal:${capabilityId}`, stepOutputs, signal,
    ...(engineCheckpoint !== undefined ? { engineCheckpoint } : {}),
  }) as Promise<any>;
}

describe('lawyer pack host adapters with real files', () => {
  it('parses authorized documents, renders the official template and publishes a verifiable delivery', async () => {
    const sourcePath = path.join(fixture, 'contract.docx');
    await fs.writeFile(sourcePath, await plainMarkdownToDocxBuffer('# 设备采购合同\n\n买方：测试买方\n卖方：测试卖方'));
    await grants.grant({ id: 'grant-documents.parse', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'documents.parse', createdAt: 2, sourcePaths: [sourcePath], outputRoot: output, hosts: ['flk.npc.gov.cn'] });
    const parsed = await invoke('documents.parse', { files: [
      { path: sourcePath, name: 'contract.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
      { path: sourcePath, name: 'contract-copy.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    ] });
    expect(parsed.documents[0].text).toContain('设备采购合同');
    expect(parsed.documents[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(parsed.documents[1].duplicateOf).toBe(parsed.documents[0].id);

    const rendered = await invoke('documents.render', {
      artifactRequests: [
        { id: 'official', name: '要素式起诉状.docx', renderer: 'official-docx-template', templateResourcePath: 'resources/legal-forms/sale-contract/complaint-template.docx', templateData: { claimantName: '测试买方', respondentName: '测试卖方', signatureName: '测试买方', claims: '测试诉讼请求' } },
        { id: 'workbook', name: '计算明细.xlsx', renderer: 'markdown-table-xlsx', content: '| 项目 | 金额 |\n| --- | --- |\n| 损失 | 100.00 |' },
        { id: 'report', name: '案件底稿.docx', renderer: 'markdown-docx', content: '# 案件底稿\n\n保留来源。' },
      ],
    });
    expect(rendered.artifacts).toHaveLength(3);
    const templateXml = new TextDecoder().decode(unzipSync(await fs.readFile(rendered.artifacts[0].path))['word/document.xml']);
    expect(templateXml.length).toBeGreaterThan(1000);
    expect(templateXml).toContain('测试买方');
    expect(templateXml).toContain('测试卖方');
    expect(templateXml).toContain('测试诉讼请求');
    expect(templateXml).not.toContain('[[claimantName]]');
    expect(templateXml).not.toContain('[[respondentName]]');
    expect(templateXml).not.toContain('[[signatureName]]');
    expect(templateXml).toContain('w:left="1200"');
    expect(templateXml).toContain('w:right="1200"');
    const gridWidths = [...templateXml.matchAll(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/g)].map((match) =>
      [...match[1].matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].reduce((sum, column) => sum + Number(column[1]), 0));
    expect(gridWidths.every((width) => width <= 11906 - 2400)).toBe(true);
    const workFooter = new TextDecoder().decode(unzipSync(await fs.readFile(rendered.artifacts[2].path))['word/footer1.xml']);
    expect(workFooter).toContain('承办律师复核');

    const evidencePdfPath = path.join(output, 'evidence.pdf');
    const evidencePdf = await PDFDocument.create();
    evidencePdf.addPage([300, 300]);
    evidencePdf.addPage([300, 300]);
    const evidencePdfBytes = await evidencePdf.save();
    await fs.writeFile(evidencePdfPath, evidencePdfBytes);
    const deliveryDocuments = [...parsed.documents, {
      id: 'source-pdf-evidence', name: 'evidence.pdf', kind: 'other-document', path: evidencePdfPath, mime: 'application/pdf',
      size: evidencePdfBytes.length, sha256: createHash('sha256').update(evidencePdfBytes).digest('hex'), text: '两页 PDF 证据',
      extractionKind: 'pdf-text', truncated: false, warnings: [],
    }];
    const sourceResult: any = {
      matter: { title: '设备采购争议', sources: deliveryDocuments },
      pleading: { issues: [] },
      artifacts: rendered.artifacts,
      reviewDecisions: [],
      lineageId: 'lineage',
      revision: 1,
      summary: '测试案件来源结果',
    };
    sourceResult.sourceFingerprint = fingerprintLegalIntakeResult(sourceResult);
    const priorDelivery = { generationId: 'historical-delivery', sourceFingerprint: 'a'.repeat(64) };
    const prepared = await invoke('delivery.prepare', {
      ...rendered,
      result: sourceResult,
      documents: deliveryDocuments,
      deliveries: [priorDelivery],
      expectedSourceFingerprint: sourceResult.sourceFingerprint,
      reports: { matter: '# 阅读版\n\n真实文件。' },
    });
    expect(prepared.artifacts.some((item: any) => item.relativePath === '03-阅读版/案件材料整理阅读版.pdf')).toBe(true);
    expect(prepared.artifacts.filter((item: any) => item.kind === 'source-material')).toHaveLength(2);
    expect(prepared.pageMap[0]).toMatchObject({ startPage: 1, endPage: 1, pageCount: 1 });
    expect(prepared.pageMap[1]).toMatchObject({ relativePath: '01-材料/002-evidence.pdf', startPage: 2, endPage: 3, pageCount: 2 });
    await expect(invoke('delivery.publish', {
      manifest: {
        schemaVersion: 1, generationId: 'legal-execution', sourceTaskId: 'source', lineageId: 'lineage', revision: 1,
        createdAt: prepared.createdAt, sourceFingerprint: sourceResult.sourceFingerprint, generatorVersion: 'test', warnings: [], mode: 'final',
      },
    }, { 'delivery-prepare': { output: prepared } })).rejects.toThrow();
    await expect(fs.stat(path.join(output, 'published', 'legal-execution'))).rejects.toThrow();
    const published = await invoke('delivery.publish', {
      manifest: {
        schemaVersion: 1, generationId: 'legal-execution', sourceTaskId: 'source', lineageId: 'lineage', revision: 1,
        createdAt: prepared.createdAt, sourceFingerprint: sourceResult.sourceFingerprint, generatorVersion: 'test', warnings: [], mode: 'draft',
      },
    }, { 'delivery-prepare': { output: prepared } });
    expect(published).toMatchObject({ published: true, mode: 'draft', testDraft: false, readyForFinalDelivery: false });
    expect(published.record).toMatchObject({ generationId: 'legal-execution', sourceTaskId: 'source', lineageId: 'lineage', revision: 1, sourceFingerprint: sourceResult.sourceFingerprint, artifactCount: prepared.artifacts.length });
    expect(published.deliveries.map((item: any) => item.generationId)).toEqual(['historical-delivery', 'legal-execution']);
    expect(published.result.deliveries).toEqual(published.deliveries);
    const entries = unzipSync(await fs.readFile(published.archive.path));
    expect(entries['manifest.json']).toBeDefined();
    expect(entries['01-材料/001-contract.docx']).toBeDefined();
    expect(entries['01-材料/002-evidence.pdf']).toBeDefined();
    expect(entries['02-成果/要素式起诉状.docx']).toBeDefined();
    expect(entries['02-成果/计算明细.xlsx']).toBeDefined();
    expect(entries['03-阅读版/案件材料整理阅读版.pdf']).toBeDefined();
    expect(entries['04-汇编/材料汇编.pdf']).toBeDefined();
    expect(entries['交付清单.md']).toBeDefined();
    expect(Object.keys(entries).filter((name) => name.startsWith('01-材料/'))).toHaveLength(2);
    expect(Object.keys(entries).filter((name) => name.startsWith('01-材料/') && name.endsWith('.docx'))).toHaveLength(1);
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    expect(manifest.artifacts.length).toBe(prepared.artifacts.length);
    for (const artifact of manifest.artifacts) {
      expect(artifact).toMatchObject({ relativePath: expect.any(String), kind: expect.any(String), sha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
      expect(artifact.id).toBe(`legal-execution:${artifact.relativePath}`);
      expect(entries[artifact.relativePath]).toBeDefined();
    }
    expect(manifest.artifacts.find((item: any) => item.kind === 'reading-copy')).toMatchObject({ startPage: 1, endPage: 1, pageCount: 1 });
    expect(manifest.artifacts.find((item: any) => item.relativePath === '01-材料/002-evidence.pdf')).toMatchObject({ startPage: 2, endPage: 3, pageCount: 2 });
    expect(manifest.artifacts.find((item: any) => item.kind === 'assembly').pageCount).toBe(3);
  });

  it('exposes the single rendered artifact to generic archive steps without changing multi-artifact output', async () => {
    const rendered = await invoke('documents.render', {
      artifactRequests: [{
        id: 'official', name: '要素式起诉状.docx', renderer: 'official-docx-template',
        templateResourcePath: 'resources/legal-forms/sale-contract/complaint-template.docx',
        templateData: { claimantName: '单项买方', respondentName: '单项卖方', claims: '单项诉讼请求' },
      }],
    });
    expect(rendered.artifacts).toHaveLength(1);
    expect(rendered.artifact).toEqual(rendered.artifacts[0]);
    expect(rendered.artifact.path).toContain('要素式起诉状.docx');

    const multiple = await invoke('documents.render', {
      artifactRequests: [
        { id: 'one', name: '成果一.docx', renderer: 'markdown-docx', content: '# 一' },
        { id: 'two', name: '成果二.docx', renderer: 'markdown-docx', content: '# 二' },
      ],
    });
    expect(multiple.artifacts).toHaveLength(2);
    expect(multiple).not.toHaveProperty('artifact');
  });

  it('keeps pleading source kinds exclusive while hydrating the runtime checkpoint', async () => {
    const direct = await invoke('runtime.tasks', {
      operation: 'deliver', matter: { id: 'matter-direct', title: '直接结构化案件', causeOfAction: 'sale-contract' },
    }, {}, 'source-checkpoint', new AbortController().signal, undefined, 'pleading.fill');
    expect(direct).not.toHaveProperty('documents');
    expect(direct).not.toHaveProperty('verifiedAuthorities');
    expect(direct).not.toHaveProperty('caseIndex');
    expect(direct).not.toHaveProperty('expectedSourceFingerprint');

    const result = {
      matter: { id: 'matter-current', title: '当前案件', sources: [{ id: 'source-current' }] },
      sourceFingerprint: 'a'.repeat(64), artifacts: [], pleading: { fields: [], issues: [] }, summary: '当前案件',
    };
    const parentOutputs = {
      'task-complete': { output: { result, documents: [{ id: 'source-current' }] } },
    };
    const current = await invoke('runtime.tasks', { operation: 'deliver', result }, parentOutputs, 'source-checkpoint', new AbortController().signal, undefined, 'pleading.fill');
    expect(current.result).toEqual(result);
    expect(current).not.toHaveProperty('documents');

    const explicit = await invoke('runtime.tasks', { operation: 'deliver', result, documents: [{ id: 'explicit-source' }] }, parentOutputs, 'source-checkpoint', new AbortController().signal, undefined, 'pleading.fill');
    expect(explicit.documents).toEqual([{ id: 'explicit-source' }]);

    const directWithParent = await invoke('runtime.tasks', {
      operation: 'deliver', matter: { id: 'matter-explicit', title: '显式结构化案件', causeOfAction: 'sale-contract' },
    }, parentOutputs, 'source-checkpoint', new AbortController().signal, undefined, 'pleading.fill');
    expect(directWithParent).not.toHaveProperty('result');
    expect(directWithParent).not.toHaveProperty('documents');
    expect(directWithParent.matter.id).toBe('matter-explicit');
  });

  it('uses the NPC metadata and exact-text API inside the signed authority grant', async () => {
    npcMock.fetchNpcAuthority.mockResolvedValue({
      ok: true, status: 200, text: '第五百七十七条 原文', checkedAt: 1, contentHash: 'a'.repeat(64),
      sourceTitle: '中华人民共和国民法典', effectiveDate: '2021-01-01', current: true,
    });
    const result = await invoke('authority.fetch', { authority: {
      id: 'npc-authority', sourceUri: 'https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf', quotedText: '原文',
    } });
    expect(result.snapshot).toMatchObject({ authorityId: 'npc-authority', ok: true, text: '第五百七十七条 原文', current: true });
    expect(npcMock.fetchNpcAuthority).toHaveBeenCalledOnce();
    expect(npcMock.fetchNpcAuthority.mock.calls[0][0]).toMatchObject({ sourceUri: 'https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf', quotedText: '原文' });
  });

  it('verifies every fetched authority body and downgrades erroneous text before recomputation', async () => {
    npcMock.fetchNpcAuthority.mockImplementation(async (authority: any) => ({
      ok: true,
      status: 200,
      text: authority.id === 'valid' ? `${authority.article}${authority.quotedText}` : '错误条文与引用原文完全不同',
      checkedAt: 123,
      contentHash: authority.id === 'valid' ? 'a'.repeat(64) : 'b'.repeat(64),
      sourceTitle: authority.law,
      effectiveDate: authority.effectiveDate,
      current: true,
    }));
    const base = {
      law: '中华人民共和国民法典', article: '第五百七十七条', quotedText: '当事人一方不履行合同义务，应当承担违约责任。',
      sourceUri: 'https://flk.npc.gov.cn/detail?id=ff808081729d1efe01729d50b5c500bf', effectiveDate: '2021-01-01', kind: 'statute', status: 'official-verified',
    };
    const result = await invoke('authority.fetch', { authorities: [{ ...base, id: 'valid' }, { ...base, id: 'wrong-text' }] });
    expect(result.verifiedAuthorities[0]).toMatchObject({ id: 'valid', status: 'official-verified', checkedAt: 123 });
    expect(result.verifiedAuthorities[1]).toMatchObject({ id: 'wrong-text', status: 'invalid', checkedAt: 123 });
    expect(result.verifiedAuthorities[1].error).toContain('条号');
    expect(result.verifiedAuthorities.some((authority: any) => authority.id === 'wrong-text' && authority.status === 'official-verified')).toBe(false);
    expect(npcMock.fetchNpcAuthority).toHaveBeenCalledTimes(2);
  });

  it('does not fetch an authority from a host outside the signed grant', async () => {
    await expect(invoke('authority.fetch', { authority: { id: 'a', sourceUri: 'https://evil.example.com/text' } })).rejects.toThrow();
  });

  it('uses normalized authority URLs and rejects credentials, other protocols and ungranted ports', async () => {
    fetchMock.impl.mockResolvedValue(new Response('<html>官方法规正文</html>', { status: 200 }));
    const result = await invoke('authority.fetch', { authority: {
      id: 'court-authority', sourceUri: 'https://COURT.GOV.CN:443/statute',
    } });
    expect(fetchMock.impl).toHaveBeenCalledExactlyOnceWith('https://court.gov.cn/statute', expect.objectContaining({
      redirect: 'error', signal: expect.any(AbortSignal),
    }));
    expect(result.snapshot.finalUrl).toBe('https://court.gov.cn/statute');

    fetchMock.impl.mockClear();
    for (const sourceUri of [
      'https://user:pass@court.gov.cn/statute',
      'ftp://court.gov.cn/statute',
      'https://court.gov.cn:8443/statute',
    ]) {
      await expect(invoke('authority.fetch', { authority: { id: 'denied', sourceUri } })).rejects.toThrow();
    }
    expect(fetchMock.impl).not.toHaveBeenCalled();
    expect(npcMock.fetchNpcAuthority).not.toHaveBeenCalled();
  });

  it('maps urlsText to captures and preserves mixed-source kinds and duplicate provenance', async () => {
    await grants.grant({ id: 'grant-network.capture', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'network.capture', createdAt: 2, outputRoot: output, hosts: ['www.court.gov.cn'] });
    const duplicateText = '混合材料中的相同网页正文，保留审计但不重复交付。';
    browserMock.capture.mockImplementation(async (directory: string, seed: any, prefix: string) => {
      await fs.mkdir(directory, { recursive: true });
      const textPath = path.join(directory, `${prefix}.txt`);
      const text = seed.url.endsWith('/a') ? duplicateText : '另一份法院网页材料，包含独立事实与来源。';
      await fs.writeFile(textPath, text);
      return {
        title: `法院网页 ${prefix}`, text, textPath, domPath: path.join(directory, `${prefix}.html`), screenshotPath: path.join(directory, `${prefix}.png`),
        contentHash: createHash('sha256').update(text).digest('hex'), url: seed.url, capturedAt: 10, warnings: [],
      };
    });
    const mixed = {
      id: 'contract-source', name: '合同材料.txt', kind: 'contract', path: path.join(output, 'contract-source.txt'), mime: 'text/plain',
      size: Buffer.byteLength(duplicateText), sha256: createHash('sha256').update(duplicateText).digest('hex'), text: duplicateText,
      extractionKind: 'text', truncated: false, warnings: [],
    };
    const result = await invoke('network.capture', {
      documents: [mixed], urls: ['https://www.court.gov.cn/a', { url: 'https://www.court.gov.cn/b' }],
      urlsText: 'https://www.court.gov.cn/a\n\n  https://www.court.gov.cn/b  ',
    });
    expect(browserMock.capture).toHaveBeenCalledTimes(2);
    expect(result.documents.map((document: any) => document.kind)).toEqual(['contract', 'web-evidence', 'web-evidence']);
    expect(result.documents[1].duplicateOf).toBe('contract-source');
    expect(result.documents[2].duplicateOf).toBeUndefined();
    expect(result.documents[1].snapshotPaths.text).toContain(path.join('legal-execution', 'web'));
  });

  it('captures only normalized granted URLs with the execution abort signal', async () => {
    const controller = new AbortController();
    browserMock.capture.mockImplementation(async (directory: string, seed: any, prefix: string, signal: AbortSignal) => {
      expect(signal).toBe(controller.signal);
      await fs.mkdir(directory, { recursive: true });
      const textPath = path.join(directory, `${prefix}.txt`);
      await fs.writeFile(textPath, '法院网页正文');
      return {
        title: '法院网页', text: '法院网页正文', textPath, domPath: `${textPath}.html`, screenshotPath: `${textPath}.png`,
        contentHash: createHash('sha256').update('法院网页正文').digest('hex'), url: seed.url, capturedAt: 10, warnings: [],
      };
    });
    const result = await invoke('network.capture', { urls: ['https://WWW.COURT.GOV.CN:443/normalized'] }, {}, 'network.capture', controller.signal);
    expect(browserMock.capture.mock.calls[0][1]).toMatchObject({ url: 'https://www.court.gov.cn/normalized' });
    expect(result.documents[0].sourceUrl).toBe('https://www.court.gov.cn/normalized');

    for (const url of ['https://user:pass@www.court.gov.cn/private', 'https://www.court.gov.cn:8443/other-port']) {
      await expect(invoke('network.capture', { urls: [url] })).rejects.toThrow();
    }
    expect(browserMock.capture).toHaveBeenCalledOnce();
  });

  it('normalizes case refresh URLs and retains the last valid index when an official source fails', async () => {
    const previous = { schemaVersion: 1, libraryVersion: 'previous-valid', updatedAt: 1, cases: [] };
    await invoke('case-library.write', previous);
    const target = path.join(output, 'case-law', 'index.json');
    const controller = new AbortController();
    browserMock.capture.mockImplementation(async (_directory: string, seed: any, _prefix: string, signal: AbortSignal) => {
      expect(signal).toBe(controller.signal);
      return {
        title: '官方案例', text: '案例正文', textPath: path.join(output, 'case.txt'), domPath: path.join(output, 'case.html'), screenshotPath: path.join(output, 'case.png'),
        contentHash: 'a'.repeat(64), url: seed.url, capturedAt: 10, warnings: [],
      };
    });
    const refreshed = await invoke('case-library.refresh', {
      caseIndex: { cases: [{ id: 'case-1', officialUrl: 'https://WWW.COURT.GOV.CN:443/case-1' }] },
    }, {}, 'case-library.refresh', controller.signal);
    expect(browserMock.capture.mock.calls[0][1]).toMatchObject({ url: 'https://www.court.gov.cn/case-1' });
    expect(refreshed.captures[0].capture.url).toBe('https://www.court.gov.cn/case-1');

    await expect(invoke('case-library.refresh', {
      caseIndex: { cases: [{ id: 'wrong-port', officialUrl: 'https://www.court.gov.cn:8443/case-1' }] },
    })).rejects.toThrow();
    expect(browserMock.capture).toHaveBeenCalledOnce();
    browserMock.capture.mockRejectedValueOnce(new Error('official source temporarily unavailable'));
    await expect(invoke('case-library.refresh', {
      caseIndex: { cases: [{ id: 'case-1', officialUrl: 'https://www.court.gov.cn/case-1' }] },
    })).rejects.toThrow();
    expect(JSON.parse(await fs.readFile(target, 'utf8'))).toMatchObject({ libraryVersion: 'previous-valid', cases: [] });
  });

  it('cleans a temporary case index and preserves the committed version when aborted before rename', async () => {
    const previous = { schemaVersion: 1, libraryVersion: 'committed-valid', updatedAt: 1, cases: [] };
    await invoke('case-library.write', previous);
    const directory = path.join(output, 'case-law');
    const target = path.join(directory, 'index.json');
    const controller = new AbortController();
    const originalWriteFile = fs.writeFile;
    const writeSpy = vi.spyOn(fs, 'writeFile');
    try {
      writeSpy.mockImplementationOnce(async (file, data, options) => {
        await originalWriteFile(file, data, options);
        controller.abort();
      });
      await expect(invoke('case-library.write', {
        ...previous, libraryVersion: 'must-not-commit', cases: [{ id: 'new-case' }],
      }, {}, 'case-library.write', controller.signal)).rejects.toThrow();
    } finally {
      writeSpy.mockRestore();
    }
    expect(JSON.parse(await fs.readFile(target, 'utf8'))).toMatchObject({ libraryVersion: 'committed-valid', cases: [] });
    expect(await fs.readdir(directory)).toEqual(['index.json']);
  });

  it('checks both semantic-diff source grants before reading or invoking the worker', async () => {
    const leftPath = path.join(fixture, 'left.txt');
    const rightPath = path.join(fixture, 'right.txt');
    await fs.writeFile(leftPath, '合同价款：100元\n交付期限：十日');
    await fs.writeFile(rightPath, '合同价款：120元\n交付期限：十日');
    await grants.grant({ id: 'grant-semantic.diff', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'semantic.diff', createdAt: 2, sourcePaths: [leftPath, rightPath], outputRoot: output });
    const result = await invoke('semantic.diff', { leftPath, rightPath });
    expect(result.diff).toEqual({ changes: [], incomplete: false });
    expect(semanticMock.compare).toHaveBeenCalledOnce();

    semanticMock.compare.mockClear();
    await grants.grant({ id: 'grant-semantic.diff', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'semantic.diff', createdAt: 3, sourcePaths: [leftPath], outputRoot: output });
    await expect(invoke('semantic.diff', { leftPath, rightPath })).rejects.toThrow();
    expect(semanticMock.compare).not.toHaveBeenCalled();
  });

  it('derives frozen document inputs from left/right source pickers without duplicate file fields', async () => {
    const leftPath = path.join(fixture, 'picker-left.txt');
    const rightPath = path.join(fixture, 'picker-right.txt');
    await fs.writeFile(leftPath, '交付方式：左侧合同来源');
    await fs.writeFile(rightPath, '交付方式：右侧合同来源');
    await grants.grant({ id: 'grant-documents.parse', packId: origin.packId, releaseDigest: origin.releaseDigest, capabilityId: 'documents.parse', createdAt: 2, sourcePaths: [leftPath, rightPath], outputRoot: output });
    const parsed = await invoke('documents.parse', { leftPath, rightPath, contractSide: 'left', files: [{ path: path.join(fixture, 'stale-intake.docx'), name: 'stale-intake.docx' }] });
    expect(parsed.documents).toHaveLength(2);
    expect(parsed.documents.map((document: any) => document.name)).toEqual(['picker-left.txt', 'picker-right.txt']);
    expect(parsed.documents.map((document: any) => document.text)).toEqual(['交付方式：左侧合同来源', '交付方式：右侧合同来源']);
    expect(parsed.documents.every((document: any) => /^[a-f0-9]{64}$/.test(document.sha256) && document.path !== leftPath && document.path !== rightPath)).toBe(true);
  });

  it('restores revision inputs from inherited parent outputs without trusting new overrides as history', async () => {
    const source = { id: 'source-parent', path: path.join(output, 'parent.txt'), sha256: 'a'.repeat(64) };
    const result = {
      matter: { sources: [source], authorities: [{ id: 'authority-parent', status: 'invalid' }] },
      pleading: {}, overrides: [{ id: 'old-override', value: '旧值' }], reviewDecisions: [{ itemId: 'old', revision: 1 }],
      deliveries: [{ generationId: 'old-delivery' }], lineageId: 'lineage-parent', revision: 1, sourceFingerprint: 'c'.repeat(64),
    };
    const requested = [{ documentId: 'source-parent', fieldId: 'buyer-name', value: '新值', reason: '新修订' }];
    const restored = await invoke('runtime.tasks', { operation: 'revise', revision: 2, overrides: requested, delivery: { generationId: 'nested-generation' } }, {
      'task-complete': {
        output: { result, task: { id: 'parent-legal-task' } },
        checkpoint: {
          documents: [source], overrides: result.overrides, currentOverrides: [], result, caseIndex: { libraryVersion: 'parent-index', cases: [] }, searchedAt: 99,
          reviewDecisions: result.reviewDecisions, deliveries: result.deliveries, lineageId: 'lineage-parent', revision: 1,
        },
      },
    }, 'base-checkpoint');
    expect(restored).toMatchObject({
      revision: 2,
      generationId: 'nested-generation',
      revisionOfTaskId: 'parent-legal-task',
      sourceTaskId: 'parent-legal-task',
      lineageId: 'lineage-parent',
      searchedAt: 99,
      expectedSourceFingerprint: 'c'.repeat(64),
      overrides: requested,
      currentOverrides: result.overrides,
      documents: [source],
      verifiedAuthorities: result.matter.authorities,
      reviewDecisions: result.reviewDecisions,
      deliveries: result.deliveries,
      task: { id: 'legal-execution', origin },
    });
    expect(restored.caseIndex.libraryVersion).toBe('parent-index');
  });

  it('reads the case index from the host-owned engine checkpoint when inherited steps omit duplicate engine state', async () => {
    const restored = await invoke('runtime.tasks', { operation: 'review', decidedItemIds: ['issue-current'] }, {
      'task-complete': { output: { result: { sourceFingerprint: 'a'.repeat(64), matter: { sources: [] } }, task: { id: 'old-parent-task' } } },
      'review-commit': { output: { result: { sourceFingerprint: 'b'.repeat(64), matter: { sources: [] } }, task: { id: 'latest-reviewed-task' } } },
    }, 'source-checkpoint', undefined, { caseIndex: { libraryVersion: 'host-owned-index', cases: [] } });
    expect(restored.caseIndex.libraryVersion).toBe('host-owned-index');
    expect(restored.expectedSourceFingerprint).toBe('b'.repeat(64));
    expect(restored.sourceTaskId).toBe('latest-reviewed-task');
    expect(restored.task.id).toBe('legal-execution');
  });

  it('falls back to the latest real task identity when a newer revision output has no task field', async () => {
    const restored = await invoke('runtime.tasks', { operation: 'deliver', delivery: { generationId: 'delivery-next' } }, {
      'task-complete': { output: { result: { sourceFingerprint: 'a'.repeat(64), matter: { sources: [] } }, task: { id: 'original-source-task' } } },
      'intake.revise': { output: { result: { sourceFingerprint: 'b'.repeat(64), matter: { sources: [] } } } },
    }, 'source-checkpoint');
    expect(restored.expectedSourceFingerprint).toBe('b'.repeat(64));
    expect(restored.sourceTaskId).toBe('original-source-task');
  });

  it('rejects stale delivery fingerprints and rejected reviews without publishing side effects', async () => {
    const sourcePath = path.join(output, 'source.txt');
    const sourceText = '真实原材料';
    await fs.writeFile(sourcePath, sourceText);
    const source = {
      id: 'source-1', name: 'source.txt', kind: 'other-document', path: sourcePath, mime: 'text/plain', size: Buffer.byteLength(sourceText),
      sha256: createHash('sha256').update(sourceText).digest('hex'), text: sourceText, extractionKind: 'text', truncated: false, warnings: [],
    };
    const result: any = { matter: { title: '拒绝副作用测试', sources: [source] }, pleading: { issues: [] }, artifacts: [], lineageId: 'lineage', revision: 1, summary: '来源结果' };
    result.sourceFingerprint = fingerprintLegalIntakeResult(result);
    await expect(invoke('delivery.prepare', { result, expectedSourceFingerprint: '0'.repeat(64) })).rejects.toThrow();
    await expect(fs.stat(path.join(output, 'requests', 'legal-execution', 'delivery'))).rejects.toThrow();

    const prepared = await invoke('delivery.prepare', { result, expectedSourceFingerprint: result.sourceFingerprint });
    await expect(invoke('delivery.publish', {
      manifest: {
        schemaVersion: 1, generationId: 'legal-execution', sourceTaskId: 'source', lineageId: 'lineage', revision: 1,
        createdAt: prepared.createdAt, sourceFingerprint: '0'.repeat(64), generatorVersion: 'test', warnings: [],
      },
    }, { 'delivery-prepare': { output: prepared } })).rejects.toThrow();
    await expect(fs.stat(path.join(output, 'published', 'legal-execution'))).rejects.toThrow();
    await expect(invoke('delivery.publish', {
      approved: false,
      decision: 'reject',
      input: { manifest: { generationId: 'legal-execution', sourceFingerprint: result.sourceFingerprint } },
    }, { 'delivery-prepare': { output: prepared } })).rejects.toThrow();
    await expect(fs.stat(path.join(output, 'published', 'legal-execution'))).rejects.toThrow();
    expect(prepared.deliveries).toEqual([]);
  });
});
