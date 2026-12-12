// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { unzipSync } from "fflate";
import { createFixtureDir, createPackService, settleTask, writeTable } from "./realPacks.helpers";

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
import { financeCloseRunInput, financePriorPeriodCloseRunInput, financeRunInput } from "../../professional-packages/finance-cn/tests/fixtures";
import { BrokeredPackCapabilityAdapter } from "../pack-capability-adapters";
import { ProfessionalPackWorkbookDiscoveryService } from "./index";
import { ProfessionalPackSourceService } from "./sourceService";

async function realizeTableRequest<T extends { sources: Array<{
  id: string; path?: string; name?: string; sheet: string; range: string;
  table?: { columns: string[]; rows: Array<Array<{ value: unknown }>> };
  provenance?: unknown;
}> }>(request: T, prefix: string): Promise<{ request: T; sourcePaths: string[] }> {
  const sourcePaths: string[] = [];
  const sources = [];
  for (const source of request.sources) {
    if (!source.table) throw new Error(`测试来源 ${source.id} 缺少 TablePreview fixture`);
    const rows = source.table.rows.map((row) => row.map((cell) => cell.value));
    const sourcePath = await writeTable(fixture, `${prefix}-${source.id}.xlsx`, rows);
    sourcePaths.push(sourcePath);
    const descriptor = { ...source, table: undefined, provenance: undefined };
    delete descriptor.table;
    delete descriptor.provenance;
    sources.push({
      ...descriptor, path: sourcePath, name: path.basename(sourcePath), sheet: '台账',
      range: `A1:${String.fromCharCode(64 + source.table.columns.length)}${rows.length}`,
    });
  }
  const nextRequest = { ...request, sources: sources as T['sources'] } as T & {
    priorPeriodActivity?: {
      source: { sourceId: string; sheet: string; cell: string; address: string };
      incomeItems: Array<{ source: { sourceId: string; sheet: string; cell: string; address: string } }>;
      cashFlowItems: Array<{ source: { sourceId: string; sheet: string; cell: string; address: string } }>;
    };
  };
  if (nextRequest.priorPeriodActivity) {
    nextRequest.priorPeriodActivity = structuredClone(nextRequest.priorPeriodActivity);
    const sheetById = new Map(sources.map((source) => [source.id, source.sheet] as const));
    const align = (reference: { sourceId: string; sheet: string; cell: string; address: string }) => {
      const sheet = sheetById.get(reference.sourceId) ?? reference.sheet;
      return { ...reference, sheet, address: `${sheet}!${reference.cell}` };
    };
    nextRequest.priorPeriodActivity.source = align(nextRequest.priorPeriodActivity.source);
    nextRequest.priorPeriodActivity.incomeItems = nextRequest.priorPeriodActivity.incomeItems.map((item) => ({ ...item, source: align(item.source) }));
    nextRequest.priorPeriodActivity.cashFlowItems = nextRequest.priorPeriodActivity.cashFlowItems.map((item) => ({ ...item, source: align(item.source) }));
  }
  return { request: nextRequest, sourcePaths };
}

describe("real signed finance-cn pack through shared task service", () => {
  it('runs finance intake preflight without creating a published generation', async () => {
    const invoice = await writeTable(fixture, 'preflight-invoice.xlsx', [['号码', '金额', '对方', '日期'], ['INV-1', '100.00', '测试单位', '2026-01-10']]);
    const bank = await writeTable(fixture, 'preflight-bank.xlsx', [['流水', '金额', '发票', '对方', '日期'], ['BANK-1', '100.00', 'INV-1', '测试单位', '2026-01-11']]);
    const ledgerFile = await writeTable(fixture, 'preflight-ledger.xlsx', [['明细', '金额', '对方'], ['LEDGER-1', '100.00', '测试单位']]);
    const host = await createPackService(fixture, 'finance-cn', [invoice, bank, ledgerFile]);
    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const sources = [
      { id: 'invoice', kind: 'invoice', path: invoice, sheet: '台账', range: 'A1:D2', hasHeader: true, mapping: { columns: { invoiceNumber: 'A', amount: 'B', counterparty: 'C', date: 'D' }, direction: 'credit' } },
      { id: 'bank', kind: 'bank', path: bank, sheet: '台账', range: 'A1:E2', hasHeader: true, mapping: { columns: { id: 'A', amount: 'B', invoiceNumber: 'C', counterparty: 'D', date: 'E' }, direction: 'credit' } },
      { id: 'ledger', kind: 'ledger', path: ledgerFile, sheet: '台账', range: 'A1:C2', hasHeader: true, mapping: { columns: { id: 'A', amount: 'B' }, direction: 'credit' } },
    ];
    const started = await host.service.run({
      requestId: 'finance-preflight-task', packId: 'finance-cn', executionId: 'finance-preflight', operation: 'run',
      input: { operation: 'run', requestId: 'finance-preflight-source', revision: 1, period: { id: '2026-01', start: '2026-01-01', end: '2026-01-31' }, sources },
      grantIds: ['selected-source.read', 'selected-table.preview'], actionId: 'finance-preflight-action', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, started);
    const outputs = (completed.result as any).outputs;
    expect(outputs.preflight).toMatchObject({ schemaVersion: 1, currentStep: 'preflight', preflightOnly: true, contentReviewRequired: true });
    expect(outputs.preflight.result).toBeUndefined();
    expect(outputs.preflight.sources).toHaveLength(3);
    expect(outputs.preflight.counts).toMatchObject({ sources: 3, invoices: 1, bankTransactions: 1, ledgerEntries: 1 });
    expect(JSON.stringify(outputs.preflight)).not.toContain('测试单位');
    expect((completed.checkpoint as any)?.period).toBeUndefined();
    await expect(fs.access(path.join(host.outputRoot, 'published'))).rejects.toMatchObject({ code: 'ENOENT' });
    for (const [operation, executionId, actionId] of [
      ['review', 'finance-review', 'submit-review'],
      ['revise', 'finance-revise', 'create-revision'],
      ['deliver', 'finance-deliver', 'deliver-results'],
    ] as const) {
      await expect(host.service.createTask({
        requestId: `finance-preflight-${operation}-forbidden`, packId: 'finance-cn', executionId, operation,
        parentTaskId: completed.id, input: { operation }, actionId, expectedOrigin: host.origin,
      })).rejects.toMatchObject({ code: 'PREFLIGHT_PARENT_NOT_ALLOWED' });
    }
    await expect(host.service.createTask({
      requestId: 'finance-action-execution-mismatch', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input: { operation: 'run' }, actionId: 'finance-preflight-action', expectedOrigin: host.origin,
    })).rejects.toMatchObject({ code: 'EXECUTION_NOT_ALLOWED' });
    expect(host.ledger.state.tasks).toHaveLength(1);
  }, 30_000);

  it('discovers one real workbook, rejects stale confirmation and builds three-statement workpapers after confirmation', async () => {
    const input = financeCloseRunInput();
    const workbookPath = path.join(fixture, 'batch-close.xlsx');
    const workbook = new ExcelJS.Workbook();
    for (const source of input.sources) {
      const rows = source.table!.rows.map((row) => row.map((cell) => cell.value));
      if (source.kind === 'accounts') rows[0] = ['科目编码', '科目名称', '科目类别', '余额方向', '辅助核算'];
      if (source.kind === 'opening-balances') rows[0] = ['科目编码', '期初借方', '期初贷方', '对方单位', '单据', '到期日'];
      if (source.kind === 'vouchers') rows[0] = ['凭证号', '行号', '日期', '科目编码', '借方金额', '贷方金额', '对方单位', '单据', '到期日', '现金流', '过账证据'];
      if (source.kind === 'invoice') rows[0] = ['记录ID', '发票号码', '金额', '对方单位', '开票日期', ...Array(18).fill('')];
      if (source.kind === 'bank') rows[0] = ['流水ID', '金额', '发票号码', '对方单位', '方向', '交易日期', ...Array(6).fill('')];
      const sheetRows = source.kind === 'ledger' ? rows.map((row, index) => [...row, index === 0 ? '方向' : '贷']) : rows;
      workbook.addWorksheet(source.sheet).addRows(sheetRows);
    }
    workbook.addWorksheet('说明').addRows([['备注', '说明']]);
    await workbook.xlsx.writeFile(workbookPath);
    const unverifiedPath = path.join(fixture, 'batch-close-unverified.xlsx');
    const unverifiedWorkbook = new ExcelJS.Workbook();
    await unverifiedWorkbook.xlsx.readFile(workbookPath);
    unverifiedWorkbook.getWorksheet('凭证')!.getCell('K2').value = null;
    await unverifiedWorkbook.xlsx.writeFile(unverifiedPath);
    const unverifiedBytes = await fs.readFile(unverifiedPath);
    const originalBytes = await fs.readFile(workbookPath);
    const host = await createPackService(fixture, 'finance-cn', [workbookPath, unverifiedPath]);
    await host.grantSources('workbook.discover');
    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const discoveryService = new ProfessionalPackWorkbookDiscoveryService({
      repository: host.repository, checkEntitlement: async () => undefined,
      capabilityBroker: new BrokeredPackCapabilityAdapter(host.broker), createRequestId: () => 'real-workbook-discovery',
    });
    const discovery = await discoveryService.discover({
      packId: 'finance-cn', executionId: 'finance-preflight-identify-sources', expectedOrigin: host.origin,
      files: [{ path: workbookPath, name: path.basename(workbookPath), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: originalBytes.length }],
      grantIds: ['selected-workbook.discover'],
    });
    expect(discovery.candidates.map((candidate) => candidate.kind)).toEqual([
      'invoice', 'bank', 'ledger', 'accounts', 'opening-balances', 'vouchers',
    ]);
    expect(discovery.candidates.every((candidate) => candidate.verification === 'unverified' && candidate.requiresConfirmation)).toBe(true);
    expect(discovery.candidates.find((candidate) => candidate.kind === 'opening-balances')?.mapping.columns).toMatchObject({ accountCode: 'A', debit: 'B', credit: 'C' });
    expect(discovery.candidates.find((candidate) => candidate.kind === 'vouchers')?.missingFields).toEqual([]);
    expect(discovery.rejectedSources).toEqual([
      expect.objectContaining({ code: 'unrecognized', sheet: '说明', kind: null }),
    ]);
    expect(JSON.stringify(discovery)).not.toContain('POSTED-V1-1');
    expect(host.ledger.state.tasks).toHaveLength(0);

    const confirmedSources = discovery.candidates.map((candidate) => {
      const original = input.sources.find((source) => source.kind === candidate.kind)!;
      return {
        id: original.id, kind: original.kind, path: workbookPath, name: path.basename(workbookPath),
        sheet: candidate.sheet, range: candidate.range, hasHeader: candidate.hasHeader,
        // The reviewer retains the complete declared mappings, including fields
        // beyond the identifier's minimal proposal (cash flow/auxiliary/etc.).
        mapping: structuredClone(original.mapping),
        discoverySha256: candidate.discoverySha256, discoverySize: candidate.discoverySize,
      };
    });
    if (!input.closePolicy) throw new Error('missing close policy');
    const voucherSource = input.sources.find((source) => source.kind === 'vouchers')!;
    const indirectRef = (cell: string) => ({
      sourceId: voucherSource.id, sheet: voucherSource.sheet, cell, address: `${voucherSource.sheet}!${cell}`,
    });
    const itemByAccount: Record<string, string> = {
      '1001': 'monetary-funds', '1122': 'accounts-receivable', '2202': 'accounts-payable',
      '4001': 'paid-in-capital', '6001': 'operating-revenue', '6601': 'admin-expenses',
      '1601': 'fixed-assets', '1602': 'fixed-assets',
    };
    const closePolicy = {
      ...structuredClone(input.closePolicy), taxonomy: 'prc-general-v1' as const,
      currentEarningsItem: 'retained-earnings',
      statementMappings: input.closePolicy.statementMappings.map((mapping) => ({ ...mapping, item: itemByAccount[mapping.accountCode] ?? mapping.item })),
      cashFlowItems: input.closePolicy.cashFlowItems.map((item) => ({ ...item, category: 'operating' as const })),
      indirectAdjustments: [
        { label: '折旧加回', amount: '10.00', sourceRefs: [indirectRef('A2')] },
        { label: '经营性应收项目增加', amount: '-170.00', sourceRefs: [indirectRef('A4')] },
      ],
    };
    const runInput = {
      operation: 'run' as const, requestId: 'real-discovered-close-stale', revision: 1,
      period: input.period, sources: confirmedSources, closePolicy,
    };
    const grantIds = ['selected-source.read', 'selected-table.preview', 'selected-workbook.discover'];
    await fs.appendFile(workbookPath, Buffer.from([0]));
    const stale = await host.service.run({
      requestId: 'real-discovered-close-stale-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input: runInput, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, stale)).rejects.toThrow(/read-sources.*capability execution failed/i);
    expect(host.ledger.task(stale.id).status).toBe('failed');
    await fs.writeFile(workbookPath, originalBytes);

    const started = await host.service.run({
      requestId: 'real-discovered-close-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input: { ...runInput, requestId: 'real-discovered-close' }, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, started);
    const result = (completed.result as any).outputs.reconciled.result;
    expect(result.sources).toHaveLength(6);
    expect(result.sources.every((source: any) => source.path === workbookPath && source.provenance.sha256 === discovery.candidates[0].discoverySha256)).toBe(true);
    expect(result.accountingClose.conserved, JSON.stringify({
      exceptions: result.accountingClose.exceptions,
      balance: result.accountingClose.balanceSheetStatement && { difference: result.accountingClose.balanceSheetStatement.difference, unmapped: result.accountingClose.balanceSheetStatement.unmappedItems },
      income: result.accountingClose.incomeStatementStatement,
      cash: result.accountingClose.cashFlowStatement,
    })).toBe(true);
    expect(result.accountingClose.balanceSheetStatement).toMatchObject({ kind: 'workpaper', statement: 'balance-sheet', conserved: true, difference: '0.00', openingDifference: '0.00' });
    expect(result.accountingClose.balanceSheetStatement.totalAssets).toMatchObject({ closing: '1390.00', opening: '1200.00' });
    expect(result.accountingClose.balanceSheetStatement.lines.find((line: any) => line.item === 'total-assets')).toMatchObject({ closing: '1390.00', opening: '1200.00' });
    expect(result.accountingClose.incomeStatementStatement).toMatchObject({
      kind: 'workpaper', statement: 'income-statement', operatingProfit: '170.00', totalProfit: '170.00', netProfit: '170.00', conserved: true,
    });
    expect(result.accountingClose.incomeStatementStatement.lines.find((line: any) => line.item === 'operating-profit')).toMatchObject({ closing: '170.00' });
    expect(result.accountingClose.incomeStatementStatement.lines.find((line: any) => line.item === 'net-profit')).toMatchObject({ closing: '170.00' });
    expect(result.accountingClose.cashFlowStatement.categoryTotals).toEqual(expect.arrayContaining([
      expect.objectContaining({ category: 'operating', inflow: '120.00', outflow: '110.00', net: '10.00' }),
      expect.objectContaining({ category: 'investing', net: '0.00' }),
      expect.objectContaining({ category: 'financing', net: '0.00' }),
    ]));
    expect(result.accountingClose.cashFlowStatement).toMatchObject({ kind: 'workpaper', statement: 'cash-flow', conserved: true, netIncrease: '10.00' });
    expect(result.accountingClose.cashFlowStatement.indirect).toMatchObject({
      netProfit: '170.00', operatingCashFlow: '10.00', difference: '0.00', conserved: true,
    });
    expect(result.accountingClose.notes.disclosures.find((note: any) => note.noteId === 'note-2')?.table.rows.map((row: any) => row[1]).filter((amount: string) => amount !== '0.00')).toEqual(['180.00', '200.00']);
    expect(result.accountingClose.notes.disclosures.find((note: any) => note.noteId === 'note-3')?.table.rows.map((row: any) => row[1]).filter((amount: string) => amount !== '0.00')).toEqual(['20.00', '300.00']);
    expect(result.accountingClose.incomeStatementStatement).toMatchObject({ kind: 'workpaper', statement: 'income-statement', conserved: true });
    expect(result.accountingClose.cashFlowStatement).toMatchObject({ kind: 'workpaper', statement: 'cash-flow', conserved: true });
    expect(result.accountingClose.balanceSheetStatement.totalAssets.closing).toBe(result.accountingClose.balanceSheetStatement.totalLiabilitiesAndEquity.closing);
    expect(result.accountingClose.externalPosting).toBe(false);
    expect(result.accountingClose.ledgerWriteback).toBe(false);
    await expect(fs.access(path.join(host.outputRoot, 'published'))).rejects.toMatchObject({ code: 'ENOENT' });

    const delivered = await host.service.run({
      requestId: 'real-discovered-three-statement-draft-task', packId: 'finance-cn', executionId: 'finance-deliver-sensitive', operation: 'deliver',
      parentTaskId: completed.id,
      input: {
        operation: 'deliver', requestId: 'real-discovered-close', revision: 1, expectedFingerprint: result.resultFingerprint,
        delivery: {
          generationId: 'real-discovered-three-statement-draft', mode: 'draft', scope: 'sensitive-detail',
          sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
        },
      },
      grantIds, actionId: 'deliver-sensitive-results', expectedOrigin: host.origin,
    });
    const published = await settleTask(host.ledger, host.service, delivered);
    const archivePath = (published.result as any).outputs.published.archive.path;
    const entries = unzipSync(await fs.readFile(archivePath));
    const deliveredBook = new ExcelJS.Workbook();
    await deliveredBook.xlsx.load(entries['财务敏感结账底稿.xlsx'] as unknown as ArrayBuffer);
    expect(deliveredBook.worksheets.map((sheet) => sheet.name)).toEqual(expect.arrayContaining([
      '资产负债表底稿(三表)', '利润表底稿(多步式)', '利润分层(三表)', '现金流量表(三分类)', '间接法补充资料', '附注 note-2', '附注 note-3',
    ]));
    const rowByLabel = (sheetName: string, label: string, labelColumn = 1): unknown[] => {
      const sheet = deliveredBook.getWorksheet(sheetName);
      if (!sheet) throw new Error(`缺少交付工作表 ${sheetName}`);
      let found: unknown[] | undefined;
      sheet.eachRow((row) => {
        if (String(row.getCell(labelColumn).value) === label) found = (row.values as unknown[]).slice(1);
      });
      if (!found) throw new Error(`工作表 ${sheetName} 缺少行 ${label}`);
      return found;
    };
    expect(rowByLabel('资产负债表底稿(三表)', '流动资产合计', 2)).toEqual(['9', '流动资产合计', 'asset', '流动', '1390.00', '1200.00', '1001、1122', '—', '—(not-provided)']);
    expect(rowByLabel('资产负债表底稿(三表)', '资产总计', 2)).toEqual(['17', '资产总计', 'asset', '—', '1390.00', '1200.00', '1001、1122、1601、1602', '—', '—(not-provided)']);
    expect(rowByLabel('资产负债表小计(三表)', '负债和所有者权益总计')).toEqual(['负债和所有者权益总计', '1390.00', '1200.00', '—', '—(not-provided)']);
    expect(rowByLabel('利润表底稿(多步式)', '营业利润', 2)).toEqual(['10', '营业利润', 'income', '170.00', '—', '—', '—(not-provided)']);
    expect(rowByLabel('利润表底稿(多步式)', '净利润', 2)).toEqual(['15', '净利润', 'income', '170.00', '—', '—', '—(not-provided)']);
    expect(rowByLabel('现金流量表(三分类)', '经营活动产生的现金流量')).toEqual(['经营活动产生的现金流量', '120.00', '110.00', '10.00', '—', '—', '—', '—', '—(not-provided)']);
    expect(rowByLabel('间接法补充资料', '净利润')).toEqual(['净利润', '170.00', '多步式利润表净利润']);
    expect(rowByLabel('间接法补充资料', '折旧加回')).toEqual(['折旧加回', '10.00', '凭证!A2']);
    expect(rowByLabel('间接法补充资料', '经营性应收项目增加')).toEqual(['经营性应收项目增加', '-170.00', '凭证!A4']);
    expect(rowByLabel('间接法补充资料', '经营活动现金流量(间接法)')).toEqual(['经营活动现金流量(间接法)', '10.00', '净利润 + 调整项合计']);
    expect(rowByLabel('间接法补充资料', '与直接法差额')).toEqual(['与直接法差额', '0.00', '一致']);
    expect(rowByLabel('附注 note-2', '-365–0天')).toEqual(['-365–0天', '180.00', 'debit', '1']);
    expect(rowByLabel('附注 note-2', '1–30天')).toEqual(['1–30天', '200.00', 'debit', '1']);
    expect(rowByLabel('附注 note-3', '-365–0天')).toEqual(['-365–0天', '20.00', 'credit', '1']);
    expect(rowByLabel('附注 note-3', '1–30天')).toEqual(['1–30天', '300.00', 'credit', '1']);

    const artifactDirectory = process.env.MYAGENT_FINANCE_DISCOVERY_ARTIFACT_DIR;
    if (artifactDirectory) {
      await fs.mkdir(artifactDirectory, { recursive: true });
      await fs.copyFile(archivePath, path.join(artifactDirectory, 'TEST-ONLY-财务发现确认三表-draft.zip'));
    }

    const unverifiedSources = confirmedSources.map((source) => ({
      ...source, path: unverifiedPath, name: path.basename(unverifiedPath),
      discoverySha256: createHash('sha256').update(unverifiedBytes).digest('hex'), discoverySize: unverifiedBytes.length,
    }));
    const unverifiedRun = await host.service.run({
      requestId: 'real-unverified-close-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input: { ...runInput, requestId: 'real-unverified-close', sources: unverifiedSources, closePolicy: input.closePolicy },
      grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    const unverifiedCompleted = await settleTask(host.ledger, host.service, unverifiedRun);
    const unverifiedResult = (unverifiedCompleted.result as any).outputs.reconciled.result;
    expect(unverifiedResult.accountingClose.conserved).toBe(true);
    expect(unverifiedResult.issues.filter((issue: any) => issue.code === 'UNVERIFIED_MATERIAL')).toHaveLength(1);
    expect(unverifiedResult.reviewSummary.readyForFinalDelivery).toBe(false);

    const unverifiedDraftStart = await host.service.run({
      requestId: 'real-unverified-close-draft-task', packId: 'finance-cn', executionId: 'finance-deliver-sensitive', operation: 'deliver',
      parentTaskId: unverifiedCompleted.id,
      input: {
        operation: 'deliver', requestId: 'real-unverified-close', revision: 1, expectedFingerprint: unverifiedResult.resultFingerprint,
        delivery: {
          generationId: 'real-unverified-close-draft', mode: 'draft', scope: 'sensitive-detail',
          sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
        },
      },
      grantIds, actionId: 'deliver-sensitive-results', expectedOrigin: host.origin,
    });
    const unverifiedDraft = await settleTask(host.ledger, host.service, unverifiedDraftStart);
    expect((unverifiedDraft.result as any).outputs.prepared.delivery.review.readyForFinalDelivery).toBe(false);

    const unverifiedReviewStart = await host.service.run({
      requestId: 'real-unverified-close-review-task', packId: 'finance-cn', executionId: 'finance-review', operation: 'review',
      parentTaskId: unverifiedCompleted.id,
      input: {
        operation: 'review', requestId: 'real-unverified-close', revision: 1,
        decisions: unverifiedResult.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any, index: number) => ({
          issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
          decision: 'reviewed', reviewer: 'HOST-UNVERIFIED-REVIEWER', reason: '知悉未验真，不代替证据', decidedAt: 200 + index,
        })),
      },
      grantIds, actionId: 'submit-review', expectedOrigin: host.origin,
    });
    const unverifiedReviewed = await settleTask(host.ledger, host.service, unverifiedReviewStart);
    const unverifiedReviewedResult = (unverifiedReviewed.result as any).outputs.reviewed.result;
    expect(unverifiedReviewedResult.issues.find((issue: any) => issue.code === 'UNVERIFIED_MATERIAL')).toMatchObject({ status: 'reviewed' });
    expect(unverifiedReviewedResult.reviewSummary.readyForFinalDelivery).toBe(false);
    const activeUnverified = await host.repository.readActive('finance-cn');
    const unverifiedDescriptor = activeUnverified!.manifest.files.find((file) => file.path === 'rules/structural-close-policy.json')!;
    const unverifiedFinalStart = await host.service.run({
      requestId: 'real-unverified-close-final-task', packId: 'finance-cn', executionId: 'finance-deliver', operation: 'deliver',
      parentTaskId: unverifiedReviewed.id,
      input: {
        operation: 'deliver', requestId: 'real-unverified-close', revision: 1,
        expectedFingerprint: unverifiedReviewedResult.resultFingerprint,
        ruleResourceBasis: {
          kind: 'signed-rule-resources', asOf: '2026-01-31',
          resources: [{ ruleSetId: 'FINANCE-CLOSE-STRUCTURAL-2026-01', relativePath: unverifiedDescriptor.path, sha256: unverifiedDescriptor.sha256 }],
        },
        delivery: { generationId: 'real-unverified-close-final', mode: 'final', scope: 'redacted-summary' },
      },
      grantIds, actionId: 'deliver-results', expectedOrigin: host.origin,
    });
    // The real host also applies its TEST-ONLY resource backstop before production final.
    // The pack-level tests above pin the exact UNVERIFIED_MATERIAL message; here we require
    // fail-closed rejection and zero new publication without relying on gate ordering.
    await expect(settleTask(host.ledger, host.service, unverifiedFinalStart)).rejects.toThrow(/职业包步骤执行失败/);
    await expect(fs.access(path.join(host.outputRoot, 'published', 'real-unverified-close-final'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 90_000);

  it('builds and delivers fully sourced prior-period comparisons through real finance hosts', async () => {
    const input = financeCloseRunInput();
    const itemValues: Record<string, string> = {
      'operating-revenue': '1000.00', 'operating-cost': '600.00', 'taxes-and-surcharges': '0.00',
      'selling-expenses': '0.00', 'admin-expenses': '100.00', 'rd-expenses': '0.00', 'financial-expenses': '0.00',
      'other-income': '0.00', 'investment-income': '0.00', 'non-operating-income': '0.00',
      'non-operating-expense': '0.00', 'income-tax-expense': '0.00',
    };
    const priorRef = (sourceId: string, sheet: string, index: number) => ({
      sourceId, sheet, cell: `B${index + 2}`, address: `${sheet}!B${index + 2}`,
    });
    const incomeItems = Object.entries(itemValues).map(([item, amount], index) => ({ item, amount, source: priorRef('PRIOR-INCOME', '比较期损益', index) }));
    const priorCashAmounts: Record<string, string> = { 'CF-RECEIPT': '100.00', 'CF-EXPENSE': '30.00', 'CF-SUPPLIER': '20.00', 'CF-REFUND': '0.00' };
    const cashItems = input.closePolicy!.cashFlowItems.map((item, index) => ({
      code: item.code, amount: priorCashAmounts[item.code] ?? '0.00', source: priorRef('PRIOR-CASH', '比较期现金流', index),
    }));
    input.priorPeriodActivity = {
      period: { id: '2025-01', start: '2025-01-01', end: '2025-01-31' },
      source: incomeItems[0]!.source,
      incomeItems, cashFlowItems: cashItems,
    };
    const priorTable = (sheet: string, rows: string[][]) => ({
      sheet, range: `A1:B${rows.length}`, columns: ['A', 'B'], totalRows: rows.length, truncated: false, warnings: [],
      rows: rows.map((row, rowIndex) => row.map((value, columnIndex) => ({ address: `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}`, value }))),
    });
    input.sources.push({
      id: 'PRIOR-INCOME', kind: 'prior-period-income', sheet: '比较期损益', range: `A1:B${incomeItems.length + 1}`, hasHeader: true,
      mapping: { columns: { item: 'A', amount: 'B' } },
      table: priorTable('比较期损益', [['item', 'amount'], ...incomeItems.map((item) => [item.item, item.amount])]),
    });
    input.sources.push({
      id: 'PRIOR-CASH', kind: 'prior-period-cash-flow', sheet: '比较期现金流', range: `A1:B${cashItems.length + 1}`, hasHeader: true,
      mapping: { columns: { code: 'A', amount: 'B' } },
      table: priorTable('比较期现金流', [['code', 'amount'], ...cashItems.map((item) => [item.code, item.amount])]),
    });
    const itemByAccount: Record<string, string> = {
      '1001': 'monetary-funds', '1122': 'accounts-receivable', '2202': 'accounts-payable',
      '4001': 'paid-in-capital', '6001': 'operating-revenue', '6601': 'admin-expenses',
    };
    input.closePolicy = {
      ...structuredClone(input.closePolicy)!, taxonomy: 'prc-general-v1', currentEarningsItem: 'retained-earnings',
      statementMappings: input.closePolicy!.statementMappings.map((mapping) => ({ ...mapping, item: itemByAccount[mapping.accountCode] ?? mapping.item })),
      cashFlowItems: input.closePolicy!.cashFlowItems.map((item) => ({ ...item, category: 'operating' as const })),
    };
    const realized = await realizeTableRequest(input, 'prior-period-close');
    const host = await createPackService(fixture, 'finance-cn', realized.sourcePaths);
    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const grantIds = ['selected-source.read', 'selected-table.preview'];
    const runStarted = await host.service.run({
      requestId: 'prior-period-run-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input: realized.request, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, runStarted);
    const result = (completed.result as any).outputs.reconciled.result;
    expect(result.sources).toHaveLength(8);
    expect(result.accountingClose.comparison).toMatchObject({ kind: 'year-over-year', status: 'available' });
    expect(result.accountingClose.incomeStatementStatement.lines.find((line: any) => line.item === 'net-profit')?.comparison)
      .toMatchObject({ prior: '300.00', delta: '-130.00', rate: '-0.433333' });
    expect(result.accountingClose.cashFlowStatement.netIncreaseComparison)
      .toMatchObject({ prior: '50.00', delta: '-40.00', rate: '-0.800000' });
    expect(result.accountingClose.balanceSheetStatement.totalAssets.comparison)
      .toMatchObject({ prior: '1200.00', delta: '190.00', rate: '0.158333' });

    const reviewedStart = await host.service.run({
      requestId: 'prior-period-review-task', packId: 'finance-cn', executionId: 'finance-review', operation: 'review', parentTaskId: completed.id,
      input: {
        schemaVersion: 1, operation: 'review', requestId: input.requestId, revision: 1, expectedRevision: 1,
        decisions: result.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any, index: number) => ({
          issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
          decision: 'reviewed', reviewer: 'PRIOR-PERIOD-REVIEWER', reason: '核对双期来源与比较结果', decidedAt: 100 + index,
        })),
      },
      grantIds, actionId: 'submit-review', expectedOrigin: host.origin,
    });
    const reviewed = await settleTask(host.ledger, host.service, reviewedStart);
    const reviewedResult = (reviewed.result as any).outputs.reviewed.result;
    const deliveredStart = await host.service.run({
      requestId: 'prior-period-sensitive-delivery-task', packId: 'finance-cn', executionId: 'finance-deliver-sensitive', operation: 'deliver', parentTaskId: reviewed.id,
      input: {
        operation: 'deliver', requestId: input.requestId, revision: 1, expectedFingerprint: reviewedResult.resultFingerprint,
        delivery: {
          generationId: 'prior-period-sensitive-draft', mode: 'draft', scope: 'sensitive-detail',
          sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
        },
      },
      grantIds, actionId: 'deliver-sensitive-results', expectedOrigin: host.origin,
    });
    const delivered = await settleTask(host.ledger, host.service, deliveredStart);
    const outputs = (delivered.result as any).outputs;
    expect(outputs.published).toMatchObject({ published: true, generationId: 'prior-period-sensitive-draft' });
    const entries = unzipSync(await fs.readFile(outputs.published.archive.path));
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    expect(manifest.resultFingerprint).toBe(reviewedResult.resultFingerprint);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(entries['财务敏感结账底稿.xlsx'] as any);
    const rowByLabel = (sheetName: string, label: string, labelColumn = 1): unknown[] => {
      const sheet = workbook.getWorksheet(sheetName)!;
      let found: unknown[] | undefined;
      sheet.eachRow((row) => { if (String(row.getCell(labelColumn).value) === label) found = (row.values as unknown[]).slice(1); });
      if (!found) throw new Error(`${sheetName} 缺少 ${label}`);
      return found;
    };
    expect(rowByLabel('利润表底稿(多步式)', '净利润', 2)).toEqual(['15', '净利润', 'income', '170.00', '300.00', '-130.00', '-43.333300%']);
    expect(rowByLabel('现金流量表(三分类)', '经营活动产生的现金流量')).toEqual(['经营活动产生的现金流量', '120.00', '110.00', '10.00', '100.00', '50.00', '50.00', '-40.00', '-80.000000%']);
    expect(rowByLabel('现金流净增加额', '现金及现金等价物净增加额')).toEqual(['现金及现金等价物净增加额', '10.00', '50.00', '-40.00', '-80.000000%']);
    expect(rowByLabel('资产负债表小计(三表)', '资产总计')).toEqual(['资产总计', '1390.00', '1200.00', '190.00', '15.833300%']);

    const overlapInput = structuredClone(realized.request);
    overlapInput.requestId = 'prior-period-overlap';
    overlapInput.priorPeriodActivity!.period.end = input.period!.start;
    const overlapStart = await host.service.run({
      requestId: 'prior-period-overlap-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input: overlapInput, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, overlapStart)).rejects.toThrow(/期间不得重叠/);
    await expect(fs.access(path.join(host.outputRoot, 'published', 'prior-period-overlap'))).rejects.toMatchObject({ code: 'ENOENT' });

    const driftInput = structuredClone(realized.request);
    driftInput.requestId = 'prior-period-drift';
    driftInput.priorPeriodActivity!.incomeItems[0]!.amount = '1001.00';
    const driftRun = await host.service.run({
      requestId: 'prior-period-drift-run-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input: driftInput, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, driftRun)).rejects.toThrow(/金额或单元格来源不一致/);
    await expect(fs.access(path.join(host.outputRoot, 'published', 'prior-period-drift'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 90_000);

  it('replaces finance comparison sources with fresh host files and recomputes delivered comparisons', async () => {
    const fixtureInput = financePriorPeriodCloseRunInput();
    const realized = await realizeTableRequest(fixtureInput, 'prior-period-source-revision');
    const input = realized.request;
    const correctedRows = fixtureInput.sources.find((source) => source.id === 'PRIOR-INCOME')!.table!.rows
      .map((row) => row.map((cell) => cell.value));
    correctedRows[1]![1] = '1100.00';
    const correctedPath = await writeTable(fixture, 'prior-period-source-revision-corrected.xlsx', correctedRows);
    const correctedSha = createHash('sha256').update(await fs.readFile(correctedPath)).digest('hex');
    const host = await createPackService(fixture, 'finance-cn', [...realized.sourcePaths, correctedPath]);
    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const grantIds = ['selected-source.read', 'selected-table.preview'];
    const runStarted = await host.service.run({
      requestId: 'prior-source-revision-run-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    const first = await settleTask(host.ledger, host.service, runStarted);
    const firstResult = (first.result as any).outputs.reconciled.result;
    const previousSha = firstResult.sources.find((source: any) => source.id === 'PRIOR-INCOME').provenance.sha256;
    const correctedSource = {
      ...structuredClone(input.sources.find((source) => source.id === 'PRIOR-INCOME')!),
      path: correctedPath, name: path.basename(correctedPath),
    };
    const revisionInput = (requestId: string, withActivity: boolean) => ({
      operation: 'revise', requestId, revision: 2,
      sources: [structuredClone(correctedSource)],
      sourceRevisions: [{
        operation: 'replace', sourceId: 'PRIOR-INCOME', expectedPreviousSha256: previousSha, newSha256: correctedSha,
        reason: 'TEST-ONLY 真实比较期原件更正', reviewer: 'PRIOR-SOURCE-REVIEWER', reviewedAt: '2026-02-01T00:00:00Z',
      }],
      ...(withActivity ? { priorPeriodActivity: {
        ...structuredClone(input.priorPeriodActivity!),
        incomeItems: input.priorPeriodActivity!.incomeItems.map((item, index) => index === 0 ? { ...item, amount: '1100.00' } : item),
      } } : {}),
    });
    const missingStarted = await host.service.run({
      requestId: 'prior-source-revision-missing-activity-task', packId: 'finance-cn', executionId: 'finance-revise-sources', operation: 'revise', parentTaskId: first.id,
      input: revisionInput('prior-source-revision-missing-r2', false), grantIds, actionId: 'create-source-revision', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, missingStarted)).rejects.toThrow(/priorPeriodActivity|比较期/);

    const revisedStarted = await host.service.run({
      requestId: 'prior-source-revision-valid-task', packId: 'finance-cn', executionId: 'finance-revise-sources', operation: 'revise', parentTaskId: first.id,
      input: revisionInput('prior-source-revision-r2', true), grantIds, actionId: 'create-source-revision', expectedOrigin: host.origin,
    });
    const revised = await settleTask(host.ledger, host.service, revisedStarted);
    const revisedResult = (revised.result as any).outputs['source-revised'].result;
    expect(revisedResult.accountingClose.incomeStatementStatement.lines.find((line: any) => line.item === 'net-profit')?.comparison)
      .toMatchObject({ prior: '400.00', delta: '-230.00', rate: '-0.575000' });
    expect(revisedResult.resultFingerprint).not.toBe(firstResult.resultFingerprint);
    expect(revisedResult.sources.find((source: any) => source.id === 'PRIOR-INCOME').provenance.sha256).toBe(correctedSha);

    const reviewStarted = await host.service.run({
      requestId: 'prior-source-revision-review-task', packId: 'finance-cn', executionId: 'finance-review', operation: 'review', parentTaskId: revised.id,
      input: {
        schemaVersion: 1, operation: 'review', requestId: revisedResult.requestId, revision: 2, expectedRevision: 2,
        decisions: revisedResult.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any, index: number) => ({
          issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
          decision: 'reviewed', reviewer: 'PRIOR-SOURCE-CURRENT-REVIEWER', reason: '复核比较期来源替换后的当前异常', decidedAt: 400 + index,
        })),
      },
      grantIds, actionId: 'submit-review', expectedOrigin: host.origin,
    });
    const reviewed = await settleTask(host.ledger, host.service, reviewStarted);
    const reviewedResult = (reviewed.result as any).outputs.reviewed.result;
    const staleStarted = await host.service.run({
      requestId: 'prior-source-revision-stale-delivery-task', packId: 'finance-cn', executionId: 'finance-deliver-sensitive', operation: 'deliver', parentTaskId: reviewed.id,
      input: {
        operation: 'deliver', requestId: revisedResult.requestId, revision: 2, expectedFingerprint: firstResult.resultFingerprint,
        delivery: { generationId: 'prior-source-revision-stale-delivery', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
      },
      grantIds, actionId: 'deliver-sensitive-results', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, staleStarted)).rejects.toThrow(/fingerprint|陈旧/i);
    await expect(fs.access(path.join(host.outputRoot, 'published', 'prior-source-revision-stale-delivery'))).rejects.toMatchObject({ code: 'ENOENT' });

    const deliveredStarted = await host.service.run({
      requestId: 'prior-source-revision-delivery-task', packId: 'finance-cn', executionId: 'finance-deliver-sensitive', operation: 'deliver', parentTaskId: reviewed.id,
      input: {
        operation: 'deliver', requestId: revisedResult.requestId, revision: 2, expectedFingerprint: reviewedResult.resultFingerprint,
        ruleResourceBasis: { kind: 'rule-free-deterministic', reason: '比较期扩展口径仅依据显式来源和当前重算，不绑定生产聚合规则' },
        delivery: { generationId: 'prior-source-revision-real-draft', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
      },
      grantIds, actionId: 'deliver-sensitive-results', expectedOrigin: host.origin,
    });
    const delivered = await settleTask(host.ledger, host.service, deliveredStarted);
    const outputs = (delivered.result as any).outputs;
    expect(outputs.published).toMatchObject({ published: true, generationId: 'prior-source-revision-real-draft' });
    const entries = unzipSync(await fs.readFile(outputs.published.archive.path));
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(entries['财务敏感结账底稿.xlsx'] as any);
    const sheet = workbook.getWorksheet('利润表底稿(多步式)')!;
    let netProfit: unknown[] | undefined;
    sheet.eachRow((row) => { if (String(row.getCell(2).value) === '净利润') netProfit = (row.values as unknown[]).slice(1); });
    expect(netProfit).toEqual(['15', '净利润', 'income', '170.00', '400.00', '-230.00', '-57.500000%']);
  }, 90_000);

  it('runs the independent finance workbench without source grants and keeps month-end parentage separate', async () => {
    const realized = await realizeTableRequest(financeCloseRunInput(), 'workbench-month-end');
    const host = await createPackService(fixture, 'finance-cn', realized.sourcePaths);
    const workbench = {
      calculator: 'investment',
      input: { discountRate: '0.1', cashflows: ['-1000', '500', '600'] },
      solve: { output: 'investment.npv', target: '0', parameter: 'investment.discountRate' },
      sensitivity: { parameter: 'investment.discountRate', values: ['0.05', '0.1', '0.2'] },
    };
    const started = await host.service.run({
      requestId: 'real-finance-workbench-task', packId: 'finance-cn', executionId: 'finance-workbench-preflight', operation: 'run',
      input: { operation: 'run', requestId: 'real-finance-workbench', revision: 1, workbench },
      actionId: 'run-financial-workbench', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, started);
    const outputs = (completed.result as any).outputs;
    expect(outputs.workbench.workbench.solve).toMatchObject({ status: 'solved', verifiedValue: '0' });
    expect(outputs.workbench.workbench.sensitivityRows).toHaveLength(3);
    expect(outputs.workbench.workbench).not.toHaveProperty('accountingClose');
    expect(outputs.workbench.workbench).not.toHaveProperty('reconciliation');
    expect(outputs.workbench.workbench).not.toHaveProperty('publications');
    const docxPath = outputs.document.artifact.path;
    const pdfPath = outputs.pdf.artifact.path;
    const xlsxPath = outputs.workbook.artifact.path;
    const docxXml = new TextDecoder().decode(unzipSync(await fs.readFile(docxPath))['word/document.xml']);
    expect(docxXml).toContain('公式变形与反求');
    expect(docxXml).toContain('敏感性分析');
    expect(docxXml).toContain('不生成发布 generation');
    expect(Buffer.from(await fs.readFile(pdfPath)).subarray(0, 4).toString()).toBe('%PDF');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(xlsxPath);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['计算摘要', '公式追溯', '反求', '情景比较', '敏感性分析', '声明']);
    const summary = workbook.getWorksheet('计算摘要')!;
    expect(summary.getCell('A2').value).toBe('主输出');
    expect(summary.getCell('C2').value).toBe('-49.59');
    await expect(fs.access(path.join(host.outputRoot, 'published'))).rejects.toMatchObject({ code: 'ENOENT' });

    for (const [operation, executionId, actionId] of [
      ['review', 'finance-review', 'submit-review'],
      ['revise', 'finance-revise', 'create-revision'],
      ['deliver', 'finance-deliver', 'deliver-results'],
    ] as const) {
      await expect(host.service.createTask({
        requestId: `workbench-parent-${operation}`, packId: 'finance-cn', executionId, operation,
        parentTaskId: completed.id, input: { operation }, actionId, expectedOrigin: host.origin,
      })).rejects.toMatchObject({ code: 'PREFLIGHT_PARENT_NOT_ALLOWED' });
    }

    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const monthEndStart = await host.service.run({
      requestId: 'workbench-month-end-run-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input: realized.request, grantIds: ['selected-source.read', 'selected-table.preview'],
      actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    const monthEnd = await settleTask(host.ledger, host.service, monthEndStart);
    if (!monthEnd.prompt) throw new Error('月结任务缺少签名元数据');
    const metadata = JSON.parse(monthEnd.prompt.slice('myagent:professional-pack-task:v1:'.length));
    expect(metadata.parentTaskId).toBeUndefined();
    expect((monthEnd.checkpoint as any)?.initialEngineCheckpoint).toBeUndefined();
    expect((monthEnd.result as any).outputs.reconciled.result.accountingClose.conserved).toBe(true);
  }, 60_000);

  it('runs finance reconciliation and publishes a real immutable delivery', async () => {
    const invoice = await writeTable(fixture, 'invoice.xlsx', [['号码', '金额', '对方', '日期'], ['INV-1', '100.00', '测试单位', '2026-01-10']]);
    const bank = await writeTable(fixture, 'bank.xlsx', [['流水', '金额', '发票', '对方', '日期'], ['BANK-1', '100.00', 'INV-1', '测试单位', '2026-01-11']]);
    const ledgerFile = await writeTable(fixture, 'ledger.xlsx', [['明细', '金额', '对方'], ['LEDGER-1', '100.00', '测试单位']]);
    const host = await createPackService(fixture, 'finance-cn', [invoice, bank, ledgerFile]);
    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const sources = [
      { id: 'invoice', kind: 'invoice', path: invoice, sheet: '台账', range: 'A1:D2', hasHeader: true, mapping: { columns: { invoiceNumber: 'A', amount: 'B', counterparty: 'C', date: 'D' }, direction: 'credit' } },
      { id: 'bank', kind: 'bank', path: bank, sheet: '台账', range: 'A1:E2', hasHeader: true, mapping: { columns: { id: 'A', amount: 'B', invoiceNumber: 'C', counterparty: 'D', date: 'E' }, direction: 'credit' } },
      { id: 'ledger', kind: 'ledger', path: ledgerFile, sheet: '台账', range: 'A1:C2', hasHeader: true, mapping: { columns: { id: 'A', amount: 'B' }, direction: 'credit' } },
    ];
    const input = { operation: 'run', requestId: 'finance-source', title: '真实财务对账', revision: 1, period: { id: '2026-01', start: '2026-01-01', end: '2026-01-31' }, sources };
    const grantIds = ['selected-source.read', 'selected-table.preview'];
    const started = await host.service.run({ requestId: 'finance-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run', input, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin });
    const completed = await settleTask(host.ledger, host.service, started);
    expect(completed.status).toBe('completed');
    const delivered = await host.service.run({
      requestId: 'finance-delivery-task', packId: 'finance-cn', executionId: 'finance-deliver', operation: 'deliver', parentTaskId: completed.id,
      input: { ...input, operation: 'deliver', delivery: { generationId: 'finance-delivery-one' } }, grantIds, actionId: 'deliver-results', expectedOrigin: host.origin,
    });
    const published = await settleTask(host.ledger, host.service, delivered);
    expect(published.status).toBe('completed');
    const outputs = (published.result as any).outputs;
    const archive = outputs.published.archive;
    const entries = unzipSync(await fs.readFile(archive.path));
    expect(entries['财务脱敏摘要.xlsx']).toBeDefined();
    expect(entries['财务脱敏摘要.docx']).toBeDefined();
    expect(entries['财务脱敏摘要.pdf']).toBeDefined();
    expect(entries['manifest.json']).toBeDefined();
    expect(outputs.published.generationId).toBe('finance-delivery-one');
    expect(outputs.recorded.result.publications).toHaveLength(1);
    expect(outputs.recorded.result.publications[0]).toMatchObject({ generationId: 'finance-delivery-one', lineageId: 'finance-source', revision: 1 });
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    expect(manifest).toMatchObject({ generationId: 'finance-delivery-one', lineageId: 'finance-source', revision: 1, mode: 'draft' });
    const firstArchiveHash = createHash('sha256').update(await fs.readFile(archive.path)).digest('hex');

    const redelivered = await host.service.run({
      requestId: 'finance-delivery-task-two', packId: 'finance-cn', executionId: 'finance-deliver', operation: 'deliver', parentTaskId: published.id,
      input: { ...input, operation: 'deliver', delivery: { generationId: 'finance-delivery-two' } }, grantIds, actionId: 'deliver-results', expectedOrigin: host.origin,
    });
    const secondPublication = await settleTask(host.ledger, host.service, redelivered);
    const secondOutputs = (secondPublication.result as any).outputs;
    expect(secondOutputs.published.generationId).toBe('finance-delivery-two');
    expect(secondOutputs.recorded.result.publications).toHaveLength(2);
    expect(secondOutputs.recorded.result.publications.map((item: any) => item.generationId)).toEqual(['finance-delivery-one', 'finance-delivery-two']);
    expect(createHash('sha256').update(await fs.readFile(archive.path)).digest('hex')).toBe(firstArchiveHash);
  }, 30_000);

  it('revises real finance sources through fresh host selections and preserves immutable old artifacts on failure', async () => {
    const financeInput = financeRunInput();
    if (!financeInput.sources) throw new Error('财务来源修订 fixture 缺少初始 sources');
    const realized = await realizeTableRequest({ ...financeInput, sources: financeInput.sources }, 'finance-source-revision');
    const input = realized.request;
    const host = await createPackService(fixture, 'finance-cn', realized.sourcePaths);
    expect(host.origin.version).toBe('2.0.0');
    let grantSequence = 0;
    // The chooser is injected per selection, just as the native host dialog returns only the user's current choice.
    const select = async (paths: string[]) => new ProfessionalPackSourceService({
      repository: host.repository, checkEntitlement: async () => undefined, grants: host.grants,
      createGrantId: () => `finance-source-host-grant-${++grantSequence}`,
      outputRootFor: () => host.outputRoot,
      chooseFiles: async (request) => {
        expect(request).toMatchObject({ packId: 'finance-cn', accept: ['xlsx'], multiple: true });
        return { canceled: false, paths };
      },
    }).chooseSources({ packId: 'finance-cn', accept: ['xlsx'], multiple: true, expectedOrigin: host.origin });

    const initialSelection = await select(realized.sourcePaths);
    expect(initialSelection.grantIds).toHaveLength(3);
    const initialGrantIds = [...initialSelection.grantIds];
    const runStarted = await host.service.run({
      requestId: 'finance-source-revision-run-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input, grantIds: initialGrantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    const calculated = await settleTask(host.ledger, host.service, runStarted);
    const first = (calculated.result as any).outputs.reconciled.result;
    const originalInvoiceSha = first.sources.find((source: any) => source.id === 'invoice-source').provenance.sha256;
    const originalInvoicePath = input.sources.find((source) => source.id === 'invoice-source')!.path!;
    const correctedInvoicePath = path.join(fixture, 'finance-source-revision-corrected-invoice.xlsx');
    const correctedWorkbook = new ExcelJS.Workbook();
    await correctedWorkbook.xlsx.readFile(originalInvoicePath);
    correctedWorkbook.getWorksheet('台账')!.getCell('C3').value = '12.34';
    await correctedWorkbook.xlsx.writeFile(correctedInvoicePath);
    const addedLedgerPath = await writeTable(fixture, 'finance-source-revision-added-ledger.xlsx', [
      ['分录ID', '金额', '发票ID'], ['L3', '5.00', 'I2'],
    ]);
    const correctedInvoice = {
      ...structuredClone(input.sources.find((source) => source.id === 'invoice-source')!),
      path: correctedInvoicePath, name: path.basename(correctedInvoicePath),
    };
    const addedLedger = {
      ...structuredClone(input.sources.find((source) => source.id === 'ledger-source')!),
      id: 'ledger-extra', path: addedLedgerPath, name: path.basename(addedLedgerPath), range: 'A1:C2',
    };
    const correctedSha = createHash('sha256').update(await fs.readFile(correctedInvoicePath)).digest('hex');
    const addedSha = createHash('sha256').update(await fs.readFile(addedLedgerPath)).digest('hex');
    expect(correctedSha).not.toBe(originalInvoiceSha);

    const oldDeliveryStarted = await host.service.run({
      requestId: 'finance-source-revision-old-delivery-task', packId: 'finance-cn', executionId: 'finance-deliver', operation: 'deliver',
      parentTaskId: calculated.id,
      input: { operation: 'deliver', requestId: first.requestId, revision: 1, delivery: { generationId: 'finance-source-revision-old', mode: 'draft', scope: 'redacted-summary' } },
      grantIds: initialGrantIds, actionId: 'deliver-results', expectedOrigin: host.origin,
    });
    const oldPublished = await settleTask(host.ledger, host.service, oldDeliveryStarted);
    const oldArchivePath = (oldPublished.result as any).outputs.published.archive.path;
    const oldArchiveBytes = await fs.readFile(oldArchivePath);
    const oldArchiveSha = createHash('sha256').update(oldArchiveBytes).digest('hex');
    const oldBaseline = JSON.stringify({ result: oldPublished.result, checkpoint: oldPublished.checkpoint });
    const oldPublication = JSON.stringify((oldPublished.result as any).outputs.recorded.result.publications[0]);

    const revisionInput = (requestId: string, expectedPreviousSha256: string, newSha256: string) => ({
      operation: 'revise', requestId, revision: 2, sources: [{ ...correctedInvoice }],
      sourceRevisions: [{
        operation: 'replace', sourceId: 'invoice-source', expectedPreviousSha256, newSha256,
        reason: 'TEST-ONLY 真实授权原件更正', reviewer: 'HOST-SOURCE-REVIEWER', reviewedAt: '2026-02-01T00:00:00Z',
      }],
    });
    const unrelatedPath = await writeTable(fixture, 'finance-source-revision-unrelated.xlsx', [['分录ID', '金额', '发票ID']]);
    const negativeCases = [
      { id: 'wrong-grant', input: revisionInput('finance-source-wrong-grant-r2', originalInvoiceSha, correctedSha), paths: [unrelatedPath] },
      { id: 'wrong-provenance', input: revisionInput('finance-source-wrong-provenance-r2', '0'.repeat(64), correctedSha), paths: [correctedInvoicePath] },
      { id: 'wrong-hash', input: revisionInput('finance-source-wrong-hash-r2', originalInvoiceSha, '0'.repeat(64)), paths: [correctedInvoicePath] },
    ];
    for (const negative of negativeCases) {
      const selection = await select(negative.paths);
      const started = await host.service.run({
        requestId: `finance-source-${negative.id}-task`, packId: 'finance-cn', executionId: 'finance-revise-sources', operation: 'revise',
        parentTaskId: oldPublished.id, input: negative.input, grantIds: [...selection.grantIds], actionId: 'create-source-revision', expectedOrigin: host.origin,
      });
      await expect(settleTask(host.ledger, host.service, started)).rejects.toThrow();
      expect(host.ledger.task(started.id).status).toBe('failed');
      expect(JSON.stringify({ result: host.ledger.task(oldPublished.id).result, checkpoint: host.ledger.task(oldPublished.id).checkpoint })).toBe(oldBaseline);
      expect(createHash('sha256').update(await fs.readFile(oldArchivePath)).digest('hex')).toBe(oldArchiveSha);
    }

    const revisedSelection = await select([correctedInvoicePath, addedLedgerPath]);
    expect(revisedSelection.grantIds.every((id) => !initialGrantIds.includes(id))).toBe(true);
    const revisedStarted = await host.service.run({
      requestId: 'finance-source-revision-valid-task', packId: 'finance-cn', executionId: 'finance-revise-sources', operation: 'revise',
      parentTaskId: oldPublished.id,
      input: {
        operation: 'revise', requestId: 'finance-source-real-revised-r2', revision: 2,
        sources: [correctedInvoice, addedLedger],
        sourceRevisions: [
          { operation: 'replace', sourceId: 'invoice-source', expectedPreviousSha256: originalInvoiceSha, newSha256: correctedSha, reason: 'TEST-ONLY 更正原始发票金额', reviewer: 'HOST-SOURCE-REVIEWER', reviewedAt: '2026-02-01T00:00:00Z' },
          { operation: 'add', sourceId: 'ledger-extra', newSha256: addedSha, reason: 'TEST-ONLY 新增授权明细账', reviewer: 'HOST-SOURCE-REVIEWER', reviewedAt: '2026-02-01T00:01:00Z' },
        ],
      },
      grantIds: [...revisedSelection.grantIds], actionId: 'create-source-revision', expectedOrigin: host.origin,
    });
    const revised = await settleTask(host.ledger, host.service, revisedStarted);
    const revisedOutputs = (revised.result as any).outputs;
    const revisedResult = revisedOutputs['source-revised'].result;
    expect(revisedResult).toMatchObject({ revision: 2, parentRequestId: first.requestId });
    expect(revisedResult.reconciliation.summary).toMatchObject({ invoiceTotal: '112.34', unmatchedInvoiceAmount: '12.34' });
    expect(revisedResult.reconciliation.ledgerEntries.map((entry: any) => entry.id)).toEqual(expect.arrayContaining(['L1', 'L2', 'L3']));
    expect(revisedResult.sources).toHaveLength(4);
    expect(revisedResult.sources.find((source: any) => source.id === 'invoice-source').provenance).toMatchObject({ originalPath: await fs.realpath(correctedInvoicePath), sha256: correctedSha });
    expect(revisedResult.sources.find((source: any) => source.id === 'ledger-extra').provenance).toMatchObject({ originalPath: await fs.realpath(addedLedgerPath), sha256: addedSha });
    expect(revisedResult.sources.find((source: any) => source.id === 'bank-source').provenance.sha256)
      .toBe(first.sources.find((source: any) => source.id === 'bank-source').provenance.sha256);
    expect(revisedResult.sourceRevisions).toEqual(expect.arrayContaining([
      expect.objectContaining({ operation: 'replace', sourceId: 'invoice-source', expectedPreviousSha256: originalInvoiceSha, newSha256: correctedSha, revision: 2 }),
      expect.objectContaining({ operation: 'add', sourceId: 'ledger-extra', newSha256: addedSha, revision: 2 }),
    ]));
    expect(revisedOutputs['source-revision-sourced'].sources.map((source: any) => source.id)).toEqual(['invoice-source', 'ledger-extra']);
    expect(revisedResult.issues.filter((issue: any) => issue.status === 'pending').every((issue: any) => issue.revision === 2)).toBe(true);

    const reviewStarted = await host.service.run({
      requestId: 'finance-source-revision-current-review-task', packId: 'finance-cn', executionId: 'finance-review', operation: 'review', parentTaskId: revised.id,
      input: {
        operation: 'review', requestId: revisedResult.requestId, revision: 2,
        decisions: revisedResult.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any, index: number) => ({
          issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision, decision: 'reviewed',
          reviewer: 'HOST-CURRENT-SOURCE-REVIEWER', reason: '复核重算后来源修订与当前异常', decidedAt: 200 + index,
        })),
      },
      grantIds: [...revisedSelection.grantIds], actionId: 'submit-review', expectedOrigin: host.origin,
    });
    const reviewed = await settleTask(host.ledger, host.service, reviewStarted);
    const reviewedResult = (reviewed.result as any).outputs.reviewed.result;
    expect(reviewedResult.reviewSummary.readyForFinalDelivery).toBe(true);
    expect(reviewedResult.reviewDecisions.some((decision: any) => decision.revision === 2)).toBe(true);

    const newDeliveryStarted = await host.service.run({
      requestId: 'finance-source-revision-new-delivery-task', packId: 'finance-cn', executionId: 'finance-deliver', operation: 'deliver', parentTaskId: reviewed.id,
      input: {
        operation: 'deliver', requestId: revisedResult.requestId, revision: 2, expectedFingerprint: reviewedResult.resultFingerprint,
        delivery: { generationId: 'finance-source-revision-new', mode: 'draft', scope: 'redacted-summary' },
      },
      grantIds: [...revisedSelection.grantIds], actionId: 'deliver-results', expectedOrigin: host.origin,
    });
    const newPublished = await settleTask(host.ledger, host.service, newDeliveryStarted);
    const newOutputs = (newPublished.result as any).outputs;
    expect(newOutputs.published).toMatchObject({ published: true, generationId: 'finance-source-revision-new', mode: 'draft', externalSubmission: false });
    const newArchiveBytes = await fs.readFile(newOutputs.published.archive.path);
    const newEntries = unzipSync(newArchiveBytes);
    for (const name of ['财务脱敏摘要.docx', '财务脱敏摘要.pdf', '财务脱敏摘要.xlsx', 'run.json', 'manifest.json']) expect(newEntries[name]?.length).toBeGreaterThan(0);
    const newManifest = JSON.parse(new TextDecoder().decode(newEntries['manifest.json']));
    const newRun = JSON.parse(new TextDecoder().decode(newEntries['run.json']));
    expect(newManifest).toMatchObject({ generationId: 'finance-source-revision-new', revision: 2, generatorVersion: 'finance-cn-1.12.0' });
    expect(newRun.result.counts).toMatchObject({ ledgerEntries: 3 });
    expect(newRun.result.sources).toHaveLength(4);
    for (const artifact of newOutputs.published.artifacts) {
      const bytes = await fs.readFile(artifact.path);
      expect(artifact.size).toBe(bytes.length);
      expect(artifact.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
    expect(newOutputs.recorded.result.publications).toHaveLength(2);
    expect(JSON.stringify(newOutputs.recorded.result.publications[0])).toBe(oldPublication);
    expect(createHash('sha256').update(await fs.readFile(oldArchivePath)).digest('hex')).toBe(oldArchiveSha);
    expect(JSON.stringify({ result: host.ledger.task(oldPublished.id).result, checkpoint: host.ledger.task(oldPublished.id).checkpoint })).toBe(oldBaseline);
  }, 60_000);

  it('audits real journal entries and publishes the sensitive workpaper only after double authorization', async () => {
    const voucherPath = await writeTable(fixture, 'journal-audit-vouchers.xlsx', [
      ['凭证号', '行号', '日期', '科目编码', '科目名称', '摘要', '借方', '贷方'],
      ['记-1', '1', '2026-11-02', '6601', '管理费用', '费用', '100.00', ''],
      ['记-1', '2', '2026-11-02', '1001', '库存现金', '费用', '', '40.00'],
      ['记-1', '3', '2026-11-02', '1002', '银行存款', '方向记反', '60.00', ''],
      ['记-2', '1', '2026-11-03', '6601', '管理费用', '重复', '100.00', ''],
      ['记-2', '2', '2026-11-03', '1001', '库存现金', '重复', '', '100.00'],
      ['记-3', '1', '2026-11-03', '6601', '管理费用', '重复', '100.00', ''],
      ['记-3', '2', '2026-11-03', '1001', '库存现金', '重复', '', '100.00'],
    ]);
    const host = await createPackService(fixture, 'finance-cn', [voucherPath]);
    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const auditInput = {
      operation: 'run', requestId: 'finance-journal-audit-source', revision: 1,
      title: '不应出现的月结标题',
      journalAudit: {
        title: '真实分录差错检查',
        period: { id: '2026-11', start: '2026-11-01', end: '2026-11-30' },
        options: { hideInformational: false },
        sources: [{
          id: 'vouchers', kind: 'vouchers', path: voucherPath, sheet: '台账', range: 'A1:H8', hasHeader: true,
          mapping: { columns: { voucherId: 'A', lineId: 'B', date: 'C', accountCode: 'D', accountName: 'E', summary: 'F', debit: 'G', credit: 'H' } },
        }],
      },
    };
    const grantIds = ['selected-source.read', 'selected-table.preview'];
    const started = await host.service.run({
      requestId: 'finance-journal-audit-task', packId: 'finance-cn', executionId: 'finance-journal-audit', operation: 'run',
      input: auditInput, grantIds, actionId: 'audit-journal-entries', expectedOrigin: host.origin,
    });
    const completed = await settleTask(host.ledger, host.service, started);
    const outputs = (completed.result as any).outputs;
    expect(outputs.prepared).toMatchObject({ requestId: 'finance-journal-audit-source', title: '真实分录差错检查', revision: 1 });
    expect(JSON.stringify(outputs)).not.toContain('不应出现的月结标题');
    const audit = outputs.audited.audit;
    expect(audit).toMatchObject({
      generatorVersion: 'finance-cn-1.12.0', requestId: 'finance-journal-audit-source', title: '真实分录差错检查',
      period: { id: '2026-11', start: '2026-11-01', end: '2026-11-30' }, periodSource: 'provided',
      externalPosting: false, ledgerWriteback: false, externalSubmission: false,
      summary: { voucherCount: 3, lineCount: 7, totalDebit: '360.00', totalCredit: '240.00', totalDifference: '120.00', unbalancedVoucherCount: 1, errorCount: 2, warningCount: 1, pass: false },
    });
    expect(audit.findings.map((finding: any) => finding.ruleId)).toEqual(['TRIAL-BALANCE-BROKEN', 'VOUCHER-UNBALANCED', 'DUPLICATE-VOUCHER']);
    expect(audit.findings.find((finding: any) => finding.ruleId === 'VOUCHER-UNBALANCED')).toMatchObject({
      severity: 'error', amount: '120.00', subject: '凭证 记-1 · 第 1、2、3 行',
    });
    expect(audit.findings.find((finding: any) => finding.ruleId === 'VOUCHER-UNBALANCED').diagnostics[0]).toMatchObject({ method: 'divide-2', lineIds: ['3'] });
    expect(audit.corrections).toEqual([
      expect.objectContaining({ kind: 'side-flip', text: '贷 1002 银行存款 120.00' }),
      expect.objectContaining({ kind: 'reversal', note: expect.stringContaining('全额冲销重复凭证 记-3'), text: '借 1001 库存现金 100.00；贷 6601 管理费用 100.00' }),
    ]);
    expect(audit.sources[0]).toMatchObject({ id: 'vouchers', kind: 'vouchers', recordCount: 7 });
    expect(audit.sources[0].sha256).toBe(createHash('sha256').update(await fs.readFile(voucherPath)).digest('hex'));
    const auditStep = ((completed.checkpoint as any)?.stepOutputs ?? {})['audit-journal-entries'];
    expect(auditStep?.checkpoint).toMatchObject({ kind: 'finance-journal-audit' });
    expect(auditStep.checkpoint.result.resultFingerprint).toBe(audit.resultFingerprint);

    // The audit is an independent lineage: month-end review and delivery cannot parent it.
    for (const [executionId, operation, actionId, input] of [
      ['finance-review', 'review', 'submit-review', { operation: 'review', requestId: audit.requestId, revision: 1, decisions: [] }],
      ['finance-deliver', 'deliver', 'deliver-results', { operation: 'deliver', requestId: audit.requestId, revision: 1, delivery: { generationId: 'month-end-from-audit' } }],
    ] as const) {
      const hijacked = await host.service.run({
        requestId: `finance-audit-parent-${executionId}-task`, packId: 'finance-cn', executionId, operation,
        parentTaskId: completed.id, input: input as Record<string, unknown>, grantIds: [], actionId, expectedOrigin: host.origin,
      });
      await expect(settleTask(host.ledger, host.service, hijacked)).rejects.toThrow('不能作为对账复核、修订或结账交付的父任务');
      expect(host.ledger.task(hijacked.id).status).toBe('failed');
    }

    // Ordinary scope is bound to the sensitive execution and rejected before any step runs.
    await expect(host.service.run({
      requestId: 'finance-journal-audit-ordinary-scope-task', packId: 'finance-cn', executionId: 'finance-journal-audit-deliver', operation: 'deliver',
      parentTaskId: completed.id,
      input: { operation: 'deliver', requestId: audit.requestId, revision: 1, delivery: { generationId: 'journal-audit-ordinary', scope: 'redacted-summary' } },
      grantIds: [], actionId: 'deliver-journal-audit', expectedOrigin: host.origin,
    })).rejects.toMatchObject({ code: 'EXECUTION_NOT_ALLOWED' });

    // One authorization is not enough; the engine fails before any file is written.
    const singleGrant = await host.service.run({
      requestId: 'finance-journal-audit-single-grant-task', packId: 'finance-cn', executionId: 'finance-journal-audit-deliver', operation: 'deliver',
      parentTaskId: completed.id,
      input: {
        operation: 'deliver', requestId: audit.requestId, revision: 1,
        delivery: { generationId: 'journal-audit-draft-partial', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true } },
      },
      grantIds: [], actionId: 'deliver-journal-audit', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, singleGrant)).rejects.toThrow('需要两个不同的显式授权');
    await expect(fs.access(path.join(host.outputRoot, 'published'))).rejects.toMatchObject({ code: 'ENOENT' });

    const delivered = await host.service.run({
      requestId: 'finance-journal-audit-deliver-task', packId: 'finance-cn', executionId: 'finance-journal-audit-deliver', operation: 'deliver',
      parentTaskId: completed.id,
      input: {
        operation: 'deliver', requestId: audit.requestId, revision: 1,
        delivery: {
          generationId: 'journal-audit-draft-real', mode: 'draft', scope: 'sensitive-detail',
          sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
        },
      },
      grantIds: [], actionId: 'deliver-journal-audit', expectedOrigin: host.origin,
    });
    const published = await settleTask(host.ledger, host.service, delivered);
    const publishedOutputs = (published.result as any).outputs;
    expect(publishedOutputs.published).toMatchObject({
      published: true, generationId: 'journal-audit-draft-real', mode: 'draft', testDraft: false,
      externalSubmission: false, readyForFinalDelivery: false,
      ruleBasis: { kind: 'rule-free-deterministic' },
      classification: { readyForFinalDelivery: false, ruleBasis: { kind: 'rule-free-deterministic' } },
    });
    const entries = unzipSync(await fs.readFile(publishedOutputs.published.archive.path));
    for (const name of ['会计分录差错检查底稿.docx', '会计分录差错检查底稿.pdf', '会计分录差错检查底稿.xlsx', 'run.json', 'manifest.json']) {
      expect(entries[name]?.length).toBeGreaterThan(0);
    }
    const manifest = JSON.parse(new TextDecoder().decode(entries['manifest.json']));
    expect(manifest).toMatchObject({
      generationId: 'journal-audit-draft-real', sourceRequestId: 'finance-journal-audit-source', revision: 1,
      mode: 'draft', testDraft: false, scope: 'sensitive-detail', readyForFinalDelivery: false,
      generatorVersion: 'finance-cn-1.12.0', ruleBasis: { kind: 'rule-free-deterministic' },
    });
    const runJson = JSON.parse(new TextDecoder().decode(entries['run.json']));
    expect(runJson).toMatchObject({ schemaVersion: 1, scope: 'sensitive-detail' });
    expect(runJson.result.resultFingerprint).toBe(audit.resultFingerprint);
    expect(runJson.result.findings.map((finding: any) => finding.ruleId)).toEqual(['TRIAL-BALANCE-BROKEN', 'VOUCHER-UNBALANCED', 'DUPLICATE-VOUCHER']);
    const workbookBytes = entries['会计分录差错检查底稿.xlsx'];
    expect(workbookBytes[0]).toBe(0x50); // real ZIP/XLSX bytes, text amounts inside
    for (const artifact of publishedOutputs.published.artifacts) {
      const bytes = await fs.readFile(artifact.path);
      expect(artifact.size).toBe(bytes.length);
      expect(artifact.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    }
    expect(publishedOutputs.audited.audit.publications).toEqual([expect.objectContaining({
      published: true, generationId: 'journal-audit-draft-real', requestId: 'finance-journal-audit-source',
      revision: 1, mode: 'draft', testDraft: false, scope: 'sensitive-detail',
      resultFingerprint: audit.resultFingerprint,
    })]);
    expect(publishedOutputs.audited.audit.publications[0].artifacts.map((artifact: any) => artifact.kind)).toEqual([
      'manifest', 'run', 'archive', 'explanation', 'document', 'workbook',
    ]);
    expect(publishedOutputs.audited.audit.publications[0].artifacts.map((artifact: any) => artifact.name).sort()).toEqual([
      'manifest.json', 'run.json', '会计分录差错检查底稿-audit-draft-real.zip'.replace('audit-draft-real', 'journal-audit-draft-real'),
      '会计分录差错检查底稿.docx', '会计分录差错检查底稿.pdf', '会计分录差错检查底稿.xlsx',
    ]);
    // A second generation keeps the first immutable and appends its own receipt.
    const second = await host.service.run({
      requestId: 'finance-journal-audit-deliver-two-task', packId: 'finance-cn', executionId: 'finance-journal-audit-deliver', operation: 'deliver',
      parentTaskId: published.id,
      input: {
        operation: 'deliver', requestId: audit.requestId, revision: 1,
        delivery: {
          generationId: 'journal-audit-draft-real-2', mode: 'draft', scope: 'sensitive-detail',
          sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
        },
      },
      grantIds: [], actionId: 'deliver-journal-audit', expectedOrigin: host.origin,
    });
    const secondPublished = await settleTask(host.ledger, host.service, second);
    const secondOutputs = (secondPublished.result as any).outputs;
    expect(secondOutputs.published.generationId).toBe('journal-audit-draft-real-2');
    expect(secondOutputs.audited.audit.publications.map((item: any) => item.generationId)).toEqual(['journal-audit-draft-real', 'journal-audit-draft-real-2']);
    expect(createHash('sha256').update(await fs.readFile(publishedOutputs.published.archive.path)).digest('hex'))
      .toBe(createHash('sha256').update(await fs.readFile((published.result as any).outputs.published.archive.path)).digest('hex'));
  }, 60_000);

  it('publishes finance six-source ordinary and sensitive TEST-ONLY drafts and rejects final', async () => {
    const realized = await realizeTableRequest(financeCloseRunInput(), 'finance-close');
    const input = realized.request;
    const host = await createPackService(fixture, 'finance-cn', realized.sourcePaths);
    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const grantIds = ['selected-source.read', 'selected-table.preview'];
    const started = await host.service.run({
      requestId: 'finance-close-run-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    const calculated = await settleTask(host.ledger, host.service, started);
    const runResult = (calculated.result as any).outputs.reconciled.result;
    expect(runResult.accountingClose).toMatchObject({ conserved: true, externalPosting: false, ledgerWriteback: false });
    const reviewStart = await host.service.run({
      requestId: 'finance-close-review-task', packId: 'finance-cn', executionId: 'finance-review', operation: 'review', parentTaskId: calculated.id,
      input: {
        ...input, operation: 'review',
        decisions: runResult.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any, index: number) => ({
          issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
          decision: 'reviewed', reviewer: 'HOST-SENSITIVE-REVIEWER', reason: 'HOST-SENSITIVE-REVIEW-REASON', decidedAt: 100 + index,
        })),
      },
      grantIds, actionId: 'submit-review', expectedOrigin: host.origin,
    });
    const reviewed = await settleTask(host.ledger, host.service, reviewStart);
    const reviewedResult = (reviewed.result as any).outputs.reviewed.result;
    expect(reviewedResult.reviewSummary.readyForFinalDelivery).toBe(true);
    const active = await host.repository.readActive('finance-cn');
    const descriptor = active!.manifest.files.find((file) => file.path === 'rules/structural-close-policy.json');
    if (!descriptor) throw new Error('缺少财务结构规则资源');
    const ruleResourceBasis = {
      kind: 'signed-rule-resources', asOf: '2026-01-31',
      resources: [{ ruleSetId: 'FINANCE-CLOSE-STRUCTURAL-2026-01', relativePath: descriptor.path, sha256: descriptor.sha256 }],
    };
    const finalStart = await host.service.run({
      requestId: 'finance-close-final-task', packId: 'finance-cn', executionId: 'finance-deliver', operation: 'deliver', parentTaskId: reviewed.id,
      input: {
        ...input, operation: 'deliver', expectedFingerprint: reviewedResult.resultFingerprint, ruleResourceBasis,
        delivery: { generationId: 'finance-close-redacted-test-draft', mode: 'draft', scope: 'redacted-summary' },
      },
      grantIds, actionId: 'deliver-results', expectedOrigin: host.origin,
    });
    const published = await settleTask(host.ledger, host.service, finalStart);
    const outputs = (published.result as any).outputs;
    expect(outputs.prepared.delivery).toMatchObject({ mode: 'draft', testDraft: true, scope: 'redacted-summary', resultFingerprint: reviewedResult.resultFingerprint });
    expect(outputs.prepared.delivery.archive.name).toContain('TEST-ONLY');
    expect(outputs.published).toMatchObject({ published: true, generationId: 'finance-close-redacted-test-draft', mode: 'draft', testDraft: true, externalSubmission: false });
    const ordinaryArchive = outputs.published.archive;
    const ordinaryBytes = await fs.readFile(ordinaryArchive.path);
    const ordinaryEntries = unzipSync(ordinaryBytes);
    expect(ordinaryEntries['TEST-ONLY-财务脱敏摘要.docx']).toBeDefined();
    expect(ordinaryEntries['TEST-ONLY-财务脱敏摘要.pdf']).toBeDefined();
    expect(ordinaryEntries['财务脱敏摘要.xlsx']).toBeDefined();
    const decoder = new TextDecoder();
    const ordinaryPublicProjection = `${decoder.decode(ordinaryEntries['run.json'])}${decoder.decode(ordinaryEntries['manifest.json'])}`;
    for (const sentinel of ['客户甲', 'INV-002', 'HOST-SENSITIVE-REVIEWER', 'HOST-SENSITIVE-REVIEW-REASON', '300.00', '/host-only']) {
      expect(ordinaryPublicProjection).not.toContain(sentinel);
    }
    const ordinaryHash = createHash('sha256').update(ordinaryBytes).digest('hex');

    const sensitiveStart = await host.service.run({
      requestId: 'finance-close-sensitive-test-draft-task', packId: 'finance-cn', executionId: 'finance-deliver-sensitive', operation: 'deliver', parentTaskId: published.id,
      input: {
        ...input, operation: 'deliver', expectedFingerprint: reviewedResult.resultFingerprint, ruleResourceBasis,
        delivery: {
          generationId: 'finance-close-sensitive-test-draft', mode: 'draft', scope: 'sensitive-detail',
          sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
        },
      },
      grantIds, actionId: 'deliver-sensitive-results', expectedOrigin: host.origin,
    });
    const sensitive = await settleTask(host.ledger, host.service, sensitiveStart);
    const sensitiveOutputs = (sensitive.result as any).outputs;
    expect(sensitiveOutputs.prepared.delivery).toMatchObject({ mode: 'draft', testDraft: true, scope: 'sensitive-detail', resultFingerprint: reviewedResult.resultFingerprint });
    expect(sensitiveOutputs.prepared.delivery.archive.name).toContain('TEST-ONLY');
    const sensitiveEntries = unzipSync(await fs.readFile(sensitiveOutputs.published.archive.path));
    expect(sensitiveEntries['财务敏感结账底稿.xlsx']).toBeDefined();
    expect(decoder.decode(sensitiveEntries['run.json'])).toContain('客户甲');
    expect(sensitiveOutputs.recorded.result.publications.map((item: any) => item.generationId)).toEqual([
      'finance-close-redacted-test-draft', 'finance-close-sensitive-test-draft',
    ]);
    expect(createHash('sha256').update(await fs.readFile(ordinaryArchive.path)).digest('hex')).toBe(ordinaryHash);

    const forbiddenFinalStart = await host.service.run({
      requestId: 'finance-close-final-forbidden-task', packId: 'finance-cn', executionId: 'finance-deliver', operation: 'deliver', parentTaskId: reviewed.id,
      input: {
        ...input, operation: 'deliver', expectedFingerprint: reviewedResult.resultFingerprint, ruleResourceBasis,
        delivery: { generationId: 'finance-close-final-forbidden', mode: 'final', scope: 'redacted-summary' },
      },
      grantIds, actionId: 'deliver-results', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, forbiddenFinalStart)).rejects.toThrow(/职业包步骤执行失败/);
    await expect(fs.access(path.join(host.outputRoot, 'published', 'finance-close-final-forbidden'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 60_000);

  it('rejects a finance TEST-ONLY draft for same-ID close semantic drift without publication', async () => {
    const driftedInput = financeCloseRunInput();
    driftedInput.closePolicy!.cashFlowItems[0]!.label = 'DRIFT-SAME-ID-CASH-LABEL';
    const realized = await realizeTableRequest(driftedInput, 'finance-close-drift');
    const input = realized.request;
    const host = await createPackService(fixture, 'finance-cn', realized.sourcePaths);
    await host.grantSources('source.read');
    await host.grantSources('table.preview');
    const grantIds = ['selected-source.read', 'selected-table.preview'];
    const started = await host.service.run({
      requestId: 'finance-close-drift-run-task', packId: 'finance-cn', executionId: 'finance-run', operation: 'run',
      input, grantIds, actionId: 'run-reconciliation', expectedOrigin: host.origin,
    });
    const calculated = await settleTask(host.ledger, host.service, started);
    const runResult = (calculated.result as any).outputs.reconciled.result;
    expect(runResult.accountingClose.conserved).toBe(true);
    const reviewStart = await host.service.run({
      requestId: 'finance-close-drift-review-task', packId: 'finance-cn', executionId: 'finance-review', operation: 'review', parentTaskId: calculated.id,
      input: {
        ...input, operation: 'review',
        decisions: runResult.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any, index: number) => ({
          issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
          decision: 'reviewed', reviewer: '财务复核员', reason: '核对当前来源', decidedAt: 100 + index,
        })),
      },
      grantIds, actionId: 'submit-review', expectedOrigin: host.origin,
    });
    const reviewed = await settleTask(host.ledger, host.service, reviewStart);
    const reviewedResult = (reviewed.result as any).outputs.reviewed.result;
    const active = await host.repository.readActive('finance-cn');
    const descriptor = active!.manifest.files.find((file) => file.path === 'rules/structural-close-policy.json')!;
    const mismatch = await host.service.run({
      requestId: 'finance-close-drift-final-task', packId: 'finance-cn', executionId: 'finance-deliver', operation: 'deliver', parentTaskId: reviewed.id,
      input: {
        ...input, operation: 'deliver', expectedFingerprint: reviewedResult.resultFingerprint,
        ruleResourceBasis: {
          kind: 'signed-rule-resources', asOf: '2026-01-31',
          resources: [{ ruleSetId: descriptor.path === 'rules/structural-close-policy.json' ? 'FINANCE-CLOSE-STRUCTURAL-2026-01' : '', relativePath: descriptor.path, sha256: descriptor.sha256 }],
        },
        delivery: { generationId: 'finance-close-semantic-mismatch', mode: 'draft', scope: 'redacted-summary' },
      },
      grantIds, actionId: 'deliver-results', expectedOrigin: host.origin,
    });
    await expect(settleTask(host.ledger, host.service, mismatch)).rejects.toThrow(/职业包步骤执行失败/);
    await expect(fs.access(path.join(host.outputRoot, 'published', 'finance-close-semantic-mismatch'))).rejects.toMatchObject({ code: 'ENOENT' });
  }, 60_000);

});
