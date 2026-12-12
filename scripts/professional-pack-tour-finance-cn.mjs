import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { unzipSync } from 'fflate';
import { setNativeValue, sleep } from './tour-helpers.mjs';
import { runWorkspaceObjectSmoke } from './professional-pack-tour-ui.mjs';

const FINANCE_FILES = {
  invoice: '财务巡游-发票-2026-01.xlsx',
  bank: '财务巡游-银行-2026-01.xlsx',
  ledger: '财务巡游-账簿-2026-01.xlsx',
  accounts: '财务巡游-科目-2026-01.xlsx',
  opening: '财务巡游-期初-2026-01.xlsx',
  vouchers: '财务巡游-凭证-2026-01.xlsx',
  sourceRevision: '财务巡游-来源修订-2026-01.xlsx',
};
const CLOSE_SHEETS = { invoice: '六来源发票', bank: '六来源银行', ledger: '六来源账簿' };
const FINANCE_RULE_PATH = 'rules/structural-close-policy.json';
const FINANCE_RULESET_ID = 'FINANCE-CLOSE-STRUCTURAL-2026-01';
const CLOSE_REVIEWER = 'SENSITIVE-UI-REVIEWER';
const CLOSE_REVIEW_REASON = 'SENSITIVE-UI-REVIEW-REASON：TEST-ONLY 已核对六来源与当前异常';
const ORDINARY_NAMES = ['财务脱敏摘要.docx', '财务脱敏摘要.pdf', '财务脱敏摘要.xlsx', 'run.json', 'manifest.json'];
const SENSITIVE_NAMES = ['财务敏感结账底稿.docx', '财务敏感结账底稿.pdf', '财务敏感结账底稿.xlsx', 'run.json', 'manifest.json'];
const JANUARY = { id: '2026-01', start: '2026-01-01', end: '2026-01-31' };
const FEBRUARY = { id: '2026-02', start: '2026-02-01', end: '2026-02-28' };
const decoder = new TextDecoder();
const FIXED_TOUR_SHEETS = {
  accounts: '固定资产科目', opening: '固定资产期初', vouchers: '固定资产凭证', cards: '固定资产卡片', events: '追加处置',
};
const PRIOR_TOUR_SHEETS = { income: '比较期损益', cash: '比较期现金流' };
const PRIOR_TOUR_ITEM_VALUES = {
  'operating-revenue': '1000.00', 'operating-cost': '600.00', 'taxes-and-surcharges': '0.00',
  'selling-expenses': '0.00', 'admin-expenses': '100.00', 'rd-expenses': '0.00', 'financial-expenses': '0.00',
  'other-income': '0.00', 'investment-income': '0.00', 'non-operating-income': '0.00',
  'non-operating-expense': '0.00', 'income-tax-expense': '0.00',
};
const PRIOR_TOUR_CASH_VALUES = { 'CF-RECEIPT': '100.00', 'CF-EXPENSE': '30.00', 'CF-SUPPLIER': '20.00', 'CF-REFUND': '0.00' };

function worksheetValues(worksheet) {
  const rows = [];
  worksheet.eachRow((row) => {
    const values = row.values;
    rows.push(Array.isArray(values) ? values.slice(1).map((value) => value === undefined ? null : value) : []);
  });
  return rows;
}

function replaceWorksheet(workbook, name, rows) {
  const existing = workbook.getWorksheet(name);
  if (existing) workbook.removeWorksheet(existing.id);
  workbook.addWorksheet(name).addRows(rows);
}

async function updateFinanceWorkbook(documentsDir, fileName, update) {
  const target = path.join(documentsDir, fileName);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(target);
  await update(workbook);
  await workbook.xlsx.writeFile(target);
}

/** Runs before launch; extends only the six files already authorized for finance-cn. */
async function prepareFinanceUiSources(documentsDir) {
  await updateFinanceWorkbook(documentsDir, FINANCE_FILES.invoice, async (workbook) => {
    const sheet = workbook.getWorksheet('发票');
    const rows = worksheetValues(sheet);
    rows[0].push('证据ID', '证据reference', '证据金额', '证据方向', '证据日期', '已核验');
    rows[1].push('', '', '', '', '', '');
    rows[2].push('UI-EVID-WRITE-OFF-I2-5', 'UI-REF-WRITE-OFF-I2-5', '5.00', '贷', '2026-01-31', true);
    replaceWorksheet(workbook, '发票', rows);
  });
  await updateFinanceWorkbook(documentsDir, FINANCE_FILES.accounts, async (workbook) => {
    const rows = worksheetValues(workbook.getWorksheet('科目'));
    rows.push(['1601', '固定资产', 'asset', 'debit', 'none'], ['1602', '累计折旧', 'asset', 'debit', 'none']);
    replaceWorksheet(workbook, FIXED_TOUR_SHEETS.accounts, rows);
    replaceWorksheet(workbook, FIXED_TOUR_SHEETS.cards, [
      ['资产ID', '期初原值', '残值', '启用月', '年限', '期初累计折旧', '期初净值', '方法', '舍入', '新增约定', '处置约定', '最终期', '固定资产科目', '累计折旧科目'],
      ['FA-1', '1200.00', '0.00', '2020-01', '10', '200.00', '1000.00', 'straight-line-monthly', 'half-up-fen', 'next-month', 'after-current-depreciation', 'remaining-balance', '1601', '1602'],
    ]);
    replaceWorksheet(workbook, FIXED_TOUR_SHEETS.events, [
      ['记录ID', '资产ID', '类型', '日期', '本期新增', '处置原值', '累计折旧转出', '处置收入'],
      ['FA-ADD-EVENT', 'FA-1', 'addition', '2026-01-15', '300.00', '0.00', '0.00', '0.00'],
      ['FA-DISP-EVENT', 'FA-1', 'disposal', '2026-01-20', '0.00', '240.00', '40.00', '180.00'],
    ]);
    replaceWorksheet(workbook, PRIOR_TOUR_SHEETS.income, [
      ['item', 'amount'], ...Object.entries(PRIOR_TOUR_ITEM_VALUES),
    ]);
    replaceWorksheet(workbook, PRIOR_TOUR_SHEETS.cash, [
      ['code', 'amount'], ...Object.entries(PRIOR_TOUR_CASH_VALUES),
    ]);
  });
  await updateFinanceWorkbook(documentsDir, FINANCE_FILES.opening, async (workbook) => {
    const rows = worksheetValues(workbook.getWorksheet('期初'));
    const equity = rows.find((row) => row[0] === '4001');
    equity[2] = '1900.00';
    rows.push(['1601', '1200.00', '0.00', '', '', ''], ['1602', '0.00', '200.00', '', '', '']);
    replaceWorksheet(workbook, FIXED_TOUR_SHEETS.opening, rows);
  });
  await updateFinanceWorkbook(documentsDir, FINANCE_FILES.vouchers, async (workbook) => {
    const rows = worksheetValues(workbook.getWorksheet('凭证'));
    rows.push(
      ['FA-ADD', '1', '2026-01-15', '1601', '300.00', '0.00', '', '', '', '', 'POSTED-FA-ADD-1'],
      ['FA-ADD', '2', '2026-01-15', '1001', '0.00', '300.00', '', '', '', 'CF-SUPPLIER', 'POSTED-FA-ADD-2'],
      ['FA-DEP', '1', '2026-01-31', '6601', '10.00', '0.00', '', '', '', '', 'POSTED-FA-DEP-1'],
      ['FA-DEP', '2', '2026-01-31', '1602', '0.00', '10.00', '', '', '', '', 'POSTED-FA-DEP-2'],
      ['FA-DISP', '1', '2026-01-20', '1602', '40.00', '0.00', '', '', '', '', 'POSTED-FA-DISP-1'],
      ['FA-DISP', '2', '2026-01-20', '1001', '180.00', '0.00', '', '', '', 'CF-RECEIPT', 'POSTED-FA-DISP-2'],
      ['FA-DISP', '3', '2026-01-20', '6601', '20.00', '0.00', '', '', '', '', 'POSTED-FA-DISP-3'],
      ['FA-DISP', '4', '2026-01-20', '1601', '0.00', '240.00', '', '', '', '', 'POSTED-FA-DISP-4'],
    );
    replaceWorksheet(workbook, FIXED_TOUR_SHEETS.vouchers, rows);
  });
  await updateFinanceWorkbook(documentsDir, FINANCE_FILES.vouchers, async (workbook) => {
    const sheet = workbook.getWorksheet('凭证');
    if (!sheet) throw new Error('月结巡游工作簿缺少凭证 Sheet');
    sheet.getCell('L1').value = '已核验';
    for (let row = 2; row <= 11; row += 1) sheet.getCell(`L${row}`).value = row === 2 ? false : true;
  });
  const revisionPath = path.join(documentsDir, FINANCE_FILES.sourceRevision);
  const revisionWorkbook = new ExcelJS.Workbook();
  revisionWorkbook.addWorksheet('更正当期账簿').addRows([
    ['分录ID', '金额', '发票ID', '流水ID', '日期'],
    ['L1', '70.00', 'I1', 'B1', '2026-01-12'],
  ]);
  revisionWorkbook.addWorksheet('新增账簿').addRows([
    ['分录ID', '金额', '发票ID', '流水ID', '日期'],
    ['L3', '5.00', 'I2', '', '2026-01-31'],
  ]);
  await revisionWorkbook.xlsx.writeFile(revisionPath);
  return [revisionPath];
}

function uiPendingEvidence() {
  const ref = (column, field) => ({ sourceId: 'invoice-source', sheet: '发票', cell: `${column}3`, address: `发票!${column}3`, field });
  const fieldSources = {
    evidenceId: ref('F', 'evidenceId'), reference: ref('G', 'reference'), amount: ref('H', 'amount'),
    direction: ref('I', 'direction'), date: ref('J', 'date'), verified: ref('K', 'verified'),
  };
  return {
    evidenceId: 'UI-EVID-WRITE-OFF-I2-5', reference: 'UI-REF-WRITE-OFF-I2-5', amount: '5.00', direction: 'credit',
    date: '2026-01-31', verified: true, source: fieldSources.evidenceId, fieldSources,
  };
}

function financeSources(documentsDir, headersOnly = false) {
  const source = (id, kind, file, sheet, range, columns) => ({
    id, kind, name: file, path: path.join(documentsDir, file), sheet,
    range: headersOnly ? range.replace(/\d+$/, '1') : range,
    hasHeader: true, mapping: { columns, direction: 'credit' },
  });
  return [
    source('invoice-source', 'invoice', FINANCE_FILES.invoice, '发票', 'A1:K3', {
      id: 'A', invoiceNumber: 'B', amount: 'C', counterparty: 'D', date: 'E',
    }),
    source('bank-source', 'bank', FINANCE_FILES.bank, '银行', 'A1:F3', {
      id: 'A', amount: 'B', invoiceNumber: 'C', counterparty: 'D', direction: '', date: 'F',
    }),
    source('ledger-source', 'ledger', FINANCE_FILES.ledger, '账簿', 'A1:E2', {
      id: 'A', amount: 'B', invoiceId: 'C', bankTransactionId: 'D', date: 'E',
    }),
  ];
}

function closeFinanceSources(documentsDir) {
  const clearColumns = Object.fromEntries([
    'id', 'businessKey', 'invoiceNumber', 'amount', 'direction', 'date', 'counterparty',
    'matchGroupId', 'invoiceId', 'bankTransactionId', 'accountCode', 'accountName', 'accountCategory',
    'normalDirection', 'auxiliary', 'debit', 'credit', 'voucherId', 'lineId', 'documentId', 'dueOn',
    'cashFlowItem', 'postedEvidence', 'assetId', 'eventId', 'eventKind', 'originalCost', 'residualValue', 'item', 'code',
    'inServiceMonth', 'usefulLifeYears', 'openingAccumulatedDepreciation', 'openingNetBookValue', 'additionAmount',
    'disposalCost', 'disposalAccumulatedDepreciation', 'disposalProceeds', 'depreciationMethod', 'depreciationRounding',
    'additionConvention', 'disposalConvention', 'finalPeriodConvention', 'fixedAssetAccountCode', 'accumulatedDepreciationAccountCode',
  ].map((field) => [field, '']));
  const source = (id, kind, file, sheet, range, columns, direction) => ({
    id, kind, name: file, path: path.join(documentsDir, file), sheet, range, hasHeader: true,
    mapping: { columns: { ...clearColumns, ...columns }, ...(direction !== undefined ? { direction } : {}) },
  });
  return [
    source('invoice-source', 'invoice', FINANCE_FILES.invoice, CLOSE_SHEETS.invoice, 'A1:E3', {
      id: 'A', invoiceNumber: 'B', amount: 'C', counterparty: 'D', date: 'E',
    }, 'credit'),
    source('bank-source', 'bank', FINANCE_FILES.bank, CLOSE_SHEETS.bank, 'A1:F3', {
      id: 'A', amount: 'B', invoiceNumber: 'C', counterparty: 'D', direction: 'E', date: 'F',
    }, 'unset'),
    source('ledger-source', 'ledger', FINANCE_FILES.ledger, CLOSE_SHEETS.ledger, 'A1:C3', {
      id: 'A', amount: 'B', invoiceId: 'C',
    }, 'credit'),
    source('accounts-source', 'accounts', FINANCE_FILES.accounts, '科目', 'A1:E7', {
      accountCode: 'A', accountName: 'B', accountCategory: 'C', normalDirection: 'D', auxiliary: 'E',
    }),
    source('opening-balances-source', 'opening-balances', FINANCE_FILES.opening, '期初', 'A1:F7', {
      accountCode: 'A', debit: 'B', credit: 'C', counterparty: 'D', documentId: 'E', dueOn: 'F',
    }),
    source('vouchers-source', 'vouchers', FINANCE_FILES.vouchers, '凭证', 'A1:K11', {
      voucherId: 'A', lineId: 'B', date: 'C', accountCode: 'D', debit: 'E', credit: 'F',
      counterparty: 'G', documentId: 'H', dueOn: 'I', cashFlowItem: 'J', postedEvidence: 'K',
    }),
  ];
}

function priorPeriodTourFixture(documentsDir, closePolicy) {
  const baseSources = closeFinanceSources(documentsDir);
  const inheritedColumns = Object.fromEntries(Object.keys(baseSources[0].mapping.columns).map((field) => [field, '']));
  const ref = (sourceId, sheet, index) => ({ sourceId, sheet, cell: `B${index + 2}`, address: `${sheet}!B${index + 2}` });
  const incomeItems = Object.entries(PRIOR_TOUR_ITEM_VALUES).map(([item, amount], index) => ({
    item, amount, source: ref('PRIOR-INCOME', PRIOR_TOUR_SHEETS.income, index),
  }));
  const cashFlowItems = closePolicy.cashFlowItems.map((item, index) => ({
    code: item.code, amount: PRIOR_TOUR_CASH_VALUES[item.code] ?? '0.00', source: ref('PRIOR-CASH', PRIOR_TOUR_SHEETS.cash, index),
  }));
  const source = (id, kind, sheet, range, columns) => ({
    id, kind, name: FINANCE_FILES.accounts, path: path.join(documentsDir, FINANCE_FILES.accounts), sheet, range, hasHeader: true,
    mapping: { columns: { ...inheritedColumns, ...columns } },
  });
  const sources = [
    ...baseSources,
    source('PRIOR-INCOME', 'prior-period-income', PRIOR_TOUR_SHEETS.income, `A1:B${incomeItems.length + 1}`, { item: 'A', amount: 'B' }),
    source('PRIOR-CASH', 'prior-period-cash-flow', PRIOR_TOUR_SHEETS.cash, `A1:B${cashFlowItems.length + 1}`, { code: 'A', amount: 'B' }),
  ];
  return {
    sources,
    priorPeriodActivity: {
      period: { id: '2025-01', start: '2025-01-01', end: '2025-01-31' },
      source: incomeItems[0].source, incomeItems, cashFlowItems,
    },
  };
}

function fixedFinanceSources(documentsDir) {
  const sources = closeFinanceSources(documentsDir);
  const accounts = sources.find((source) => source.kind === 'accounts');
  accounts.sheet = FIXED_TOUR_SHEETS.accounts;
  accounts.range = 'A1:E9';
  const opening = sources.find((source) => source.kind === 'opening-balances');
  opening.sheet = FIXED_TOUR_SHEETS.opening;
  opening.range = 'A1:F9';
  const vouchers = sources.find((source) => source.kind === 'vouchers');
  vouchers.sheet = FIXED_TOUR_SHEETS.vouchers;
  vouchers.range = 'A1:K19';
  const source = (id, kind, sheet, range, columns) => ({
    id, kind, name: FINANCE_FILES.accounts, path: path.join(documentsDir, FINANCE_FILES.accounts), sheet, range, hasHeader: true,
    mapping: { columns },
  });
  sources.push(
    source('fixed-assets-source', 'fixed-assets', FIXED_TOUR_SHEETS.cards, 'A1:N2', {
      assetId: 'A', originalCost: 'B', residualValue: 'C', inServiceMonth: 'D', usefulLifeYears: 'E',
      openingAccumulatedDepreciation: 'F', openingNetBookValue: 'G', depreciationMethod: 'H', depreciationRounding: 'I',
      additionConvention: 'J', disposalConvention: 'K', finalPeriodConvention: 'L', fixedAssetAccountCode: 'M', accumulatedDepreciationAccountCode: 'N',
    }),
    source('fixed-asset-events-source', 'fixed-asset-events', FIXED_TOUR_SHEETS.events, 'A1:H3', {
      eventId: 'A', assetId: 'B', eventKind: 'C', date: 'D', additionAmount: 'E', disposalCost: 'F',
      disposalAccumulatedDepreciation: 'G', disposalProceeds: 'H',
    }),
  );
  return sources;
}

function fixedClosePolicy(closePolicy) {
  const policy = structuredClone(closePolicy);
  const required = [
    { accountCode: '1601', statement: 'balance-sheet', item: '固定资产原值', group: 'asset', optional: true },
    { accountCode: '1602', statement: 'balance-sheet', item: '累计折旧抵减', group: 'asset', optional: true },
  ];
  if (!required.every((mapping) => policy.statementMappings.some((candidate) => canonical(candidate) === canonical(mapping)))) {
    throw new Error('财务结构资源必须显式包含固定资产原值与累计折旧报表映射');
  }
  return policy;
}

function financeRuleBasis(release) {
  const descriptor = release.manifest.files.find((file) => file.path === FINANCE_RULE_PATH);
  if (!descriptor?.sha256) throw new Error('当前签名 release 缺少财务结构规则 descriptor');
  return {
    kind: 'signed-rule-resources', asOf: JANUARY.end,
    resources: [{ ruleSetId: FINANCE_RULESET_ID, relativePath: FINANCE_RULE_PATH, sha256: descriptor.sha256 }],
  };
}

function engineResult(task, key) {
  return task?.result?.outputs?.[key]?.result;
}

function balance(result, kind, recordId) {
  return result?.reconciliation?.balances?.find((entry) => entry.kind === kind && entry.recordId === recordId);
}

function allocation(result, invoiceId, bankTransactionId) {
  return result?.reconciliation?.allocations?.find((entry) =>
    entry.invoiceId === invoiceId && entry.bankTransactionId === bankTransactionId);
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

function fen(amount) {
  if (!/^-?\d+\.\d{2}$/.test(amount ?? '')) throw new Error(`非权威 CNY 文本：${amount}`);
  const negative = amount.startsWith('-');
  const [yuan, fraction] = amount.replace(/^-/, '').split('.');
  return (negative ? -1n : 1n) * (BigInt(yuan) * 100n + BigInt(fraction));
}

function independentlyConserved(reconciliation) {
  const sides = ['invoice', 'bank'];
  const equationsHold = sides.every((kind) => {
    const side = reconciliation?.periodConservation?.[kind];
    return side?.conserved === true && side.difference === '0.00'
      && fen(side.openingAmount) + fen(side.currentAmount) - fen(side.allocatedAmount) - fen(side.resolvedAmount ?? '0.00') - fen(side.closingAmount) === 0n;
  });
  const totals = new Map();
  for (const item of reconciliation?.allocations ?? []) {
    if (fen(item.amount) <= 0n) return false;
    for (const [kind, recordId] of [['invoice', item.invoiceId], ['bank', item.bankTransactionId]]) {
      const key = `${kind}:${recordId}`;
      totals.set(key, (totals.get(key) ?? 0n) + fen(item.amount));
    }
  }
  const balancesHold = (reconciliation?.balances ?? []).every((entry) => {
    const allocated = totals.get(`${entry.kind}:${entry.recordId}`) ?? 0n;
    return fen(entry.allocatedAmount) === allocated
      && fen(entry.availableAmount) - fen(entry.allocatedAmount) === fen(entry.remainingAmount)
      && fen(entry.remainingAmount) >= 0n;
  });
  const closingHold = (reconciliation?.closingItems ?? []).every((entry) =>
    fen(entry.availableAmount) - fen(entry.allocatedAmount) - fen(entry.resolvedAmount ?? '0.00') === fen(entry.amount));
  return equationsHold && balancesHold && closingHold;
}

function cny(value) {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  return `${negative ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

function previewRecords(source) {
  const columns = source?.table?.columns ?? [];
  return (source?.table?.rows ?? []).slice(1).map((row) => Object.fromEntries(
    Object.entries(source.mapping?.columns ?? {}).map(([field, column]) => {
      const cell = row[columns.indexOf(column)];
      const value = cell && typeof cell === 'object' && 'value' in cell ? cell.value : cell;
      return [field, String(value ?? '')];
    }),
  ));
}

/**
 * Recompute the close from the actual six XLSX TablePreview rows.  This deliberately
 * does not consume accountingClose totals or its self-reported conserved flags.
 */
function independentlyRecalculatedClose(close, previewedSources, closePolicy) {
  const byKind = new Map(previewedSources.map((source) => [source.kind, source]));
  const accounts = previewRecords(byKind.get('accounts'));
  const openings = previewRecords(byKind.get('opening-balances'));
  const vouchers = previewRecords(byKind.get('vouchers'));
  const accountByCode = new Map(accounts.map((account) => [account.accountCode, account]));
  const trial = new Map(accounts.map((account) => [account.accountCode, {
    openingDebit: 0n, openingCredit: 0n, periodDebit: 0n, periodCredit: 0n,
  }]));
  const add = (record, opening) => {
    const row = trial.get(record.accountCode);
    if (!row) return;
    row[`${opening ? 'opening' : 'period'}Debit`] += fen(record.debit || '0.00');
    row[`${opening ? 'opening' : 'period'}Credit`] += fen(record.credit || '0.00');
  };
  openings.forEach((record) => add(record, true));
  vouchers.forEach((record) => add(record, false));
  const closing = new Map([...trial].map(([code, row]) => {
    const net = row.openingDebit + row.periodDebit - row.openingCredit - row.periodCredit;
    return [code, { debit: net > 0n ? net : 0n, credit: net < 0n ? -net : 0n }];
  }));
  const trialMatches = close?.trialBalance?.length === trial.size && close.trialBalance.every((row) => {
    const expected = trial.get(row.accountCode);
    const end = closing.get(row.accountCode);
    return expected && end && ['openingDebit', 'openingCredit', 'periodDebit', 'periodCredit'].every((key) => fen(row[key]) === expected[key])
      && fen(row.closingDebit) === end.debit && fen(row.closingCredit) === end.credit;
  });
  const sum = (values) => values.reduce((total, value) => total + value, 0n);
  const closingDebit = sum([...closing.values()].map((row) => row.debit));
  const closingCredit = sum([...closing.values()].map((row) => row.credit));
  const openingDebit = sum([...trial.values()].map((row) => row.openingDebit));
  const openingCredit = sum([...trial.values()].map((row) => row.openingCredit));
  const periodDebit = sum([...trial.values()].map((row) => row.periodDebit));
  const periodCredit = sum([...trial.values()].map((row) => row.periodCredit));
  const trialConservation = close?.trialBalanceConservation;
  const trialTotalsMatch = trialConservation?.closingDebit === cny(closingDebit)
    && trialConservation.closingCredit === cny(closingCredit)
    && trialConservation.openingDebit === cny(openingDebit) && trialConservation.openingCredit === cny(openingCredit)
    && trialConservation.periodDebit === cny(periodDebit) && trialConservation.periodCredit === cny(periodCredit);

  const auxiliary = new Map();
  const addAuxiliary = (record, opening) => {
    const account = accountByCode.get(record.accountCode);
    if (!['receivable', 'payable'].includes(account?.auxiliary)) return;
    const key = `${record.accountCode}\0${record.counterparty}\0${record.documentId}`;
    const item = auxiliary.get(key) ?? {
      accountCode: record.accountCode, auxiliary: account.auxiliary, counterparty: record.counterparty,
      documentId: record.documentId, dueOn: record.dueOn, openingDebit: 0n, openingCredit: 0n, periodDebit: 0n, periodCredit: 0n,
    };
    item[`${opening ? 'opening' : 'period'}Debit`] += fen(record.debit || '0.00');
    item[`${opening ? 'opening' : 'period'}Credit`] += fen(record.credit || '0.00');
    auxiliary.set(key, item);
  };
  openings.forEach((record) => addAuxiliary(record, true));
  vouchers.forEach((record) => addAuxiliary(record, false));
  const auxiliaryItems = [...auxiliary.values()].map((item) => {
    const net = item.openingDebit + item.periodDebit - item.openingCredit - item.periodCredit;
    const debit = net > 0n ? net : 0n;
    const credit = net < 0n ? -net : 0n;
    const ageDays = Math.trunc((Date.parse(`${JANUARY.end}T00:00:00Z`) - Date.parse(`${item.dueOn}T00:00:00Z`)) / 86_400_000);
    const bucketIndex = closePolicy.agingBuckets.findIndex((bucket) => ageDays >= bucket.minDays && (bucket.maxDays === null || ageDays <= bucket.maxDays));
    return { ...item, debit, credit, ageDays, bucketIndex };
  });
  const actualAuxiliary = [...(close?.receivables ?? []), ...(close?.payables ?? [])];
  const auxiliaryMatches = actualAuxiliary.length === auxiliaryItems.length && auxiliaryItems.every((expected) => {
    const actual = actualAuxiliary.find((row) => row.accountCode === expected.accountCode
      && row.counterparty === expected.counterparty && row.documentId === expected.documentId);
    return actual && actual.dueOn === expected.dueOn && actual.ageDays === expected.ageDays
      && actual.agingBucketIndex === expected.bucketIndex && fen(actual.closingDebit) === expected.debit
      && fen(actual.closingCredit) === expected.credit;
  });
  const expectedAging = [];
  for (const kind of ['receivable', 'payable']) {
    closePolicy.agingBuckets.forEach((bucket, bucketIndex) => {
      const items = auxiliaryItems.filter((item) => item.auxiliary === kind && item.bucketIndex === bucketIndex);
      const debit = sum(items.map((item) => item.debit));
      const credit = sum(items.map((item) => item.credit));
      expectedAging.push({ auxiliary: kind, bucketIndex, debit, credit, itemCount: items.length });
    });
  }
  const agingMatches = close?.agingBuckets?.length === expectedAging.length && expectedAging.every((expected) => {
    const actual = close.agingBuckets.find((row) => row.auxiliary === expected.auxiliary && row.bucketIndex === expected.bucketIndex);
    return actual && fen(actual.debit) === expected.debit && fen(actual.credit) === expected.credit
      && actual.itemCount === expected.itemCount;
  });

  const cashCodes = new Set(closePolicy.cashAccountCodes);
  const cashOpening = sum([...trial].filter(([code]) => cashCodes.has(code)).map(([, row]) => row.openingDebit - row.openingCredit));
  const cashClosing = sum([...closing].filter(([code]) => cashCodes.has(code)).map(([, row]) => row.debit - row.credit));
  const cashFlows = new Map(closePolicy.cashFlowItems.map((item) => [item.code, { inflow: 0n, outflow: 0n }]));
  for (const line of vouchers.filter((record) => cashCodes.has(record.accountCode))) {
    const flow = cashFlows.get(line.cashFlowItem);
    if (!flow) continue;
    flow.inflow += fen(line.debit || '0.00');
    flow.outflow += fen(line.credit || '0.00');
  }
  const cashFlowNet = sum([...cashFlows.values()].map((flow) => flow.inflow - flow.outflow));
  const ledgerNetChange = cashClosing - cashOpening;
  const cashMatches = close?.cashConservation?.openingNet === cny(cashOpening)
    && close.cashConservation.closingNet === cny(cashClosing)
    && close.cashConservation.ledgerNetChange === cny(ledgerNetChange)
    && close.cashConservation.cashFlowNet === cny(cashFlowNet)
    && close.cashConservation.difference === cny(ledgerNetChange - cashFlowNet)
    && close.cashFlows?.length === cashFlows.size && [...cashFlows].every(([code, expected]) => {
      const actual = close.cashFlows.find((row) => row.code === code);
      return actual && fen(actual.inflow) === expected.inflow && fen(actual.outflow) === expected.outflow
        && fen(actual.net) === expected.inflow - expected.outflow;
    });

  const workpapers = new Map();
  for (const mapping of closePolicy.statementMappings) {
    const row = trial.get(mapping.accountCode);
    const end = closing.get(mapping.accountCode);
    if (!row || !end) continue;
    const balanceSheet = mapping.statement === 'balance-sheet';
    const debit = balanceSheet ? end.debit : row.periodDebit;
    const credit = balanceSheet ? end.credit : row.periodCredit;
    const amount = ['asset', 'expense'].includes(mapping.group) ? debit - credit : credit - debit;
    const key = `${mapping.statement}\0${mapping.group}\0${mapping.item}`;
    const item = workpapers.get(key) ?? { statement: mapping.statement, group: mapping.group, item: mapping.item, amount: 0n };
    item.amount += amount;
    workpapers.set(key, item);
  }
  const incomeItems = [...workpapers.values()].filter((item) => item.statement === 'income-statement');
  const income = sum(incomeItems.filter((item) => item.group === 'income').map((item) => item.amount));
  const expense = sum(incomeItems.filter((item) => item.group === 'expense').map((item) => item.amount));
  const profit = income - expense;
  const incomeMatches = close?.incomeStatementWorkpaper?.income === cny(income)
    && close.incomeStatementWorkpaper.expense === cny(expense) && close.incomeStatementWorkpaper.profit === cny(profit)
    && close.incomeStatementWorkpaper.items?.length === incomeItems.length
    && incomeItems.every((expected) => {
      const actual = close.incomeStatementWorkpaper.items.find((row) => row.item === expected.item && row.group === expected.group);
      return actual && fen(actual.amount) === expected.amount;
    });
  const balanceItems = [...workpapers.values()].filter((item) => item.statement === 'balance-sheet');
  const assets = sum(balanceItems.filter((item) => item.group === 'asset').map((item) => item.amount));
  const liabilities = sum(balanceItems.filter((item) => item.group === 'liability').map((item) => item.amount));
  const mappedEquity = sum(balanceItems.filter((item) => item.group === 'equity').map((item) => item.amount));
  const equity = mappedEquity + profit;
  const balanceMatches = close?.balanceSheetWorkpaper?.assets === cny(assets)
    && close.balanceSheetWorkpaper.liabilities === cny(liabilities)
    && close.balanceSheetWorkpaper.mappedEquity === cny(mappedEquity)
    && close.balanceSheetWorkpaper.currentEarnings === cny(profit)
    && close.balanceSheetWorkpaper.equity === cny(equity)
    && close.balanceSheetWorkpaper.liabilitiesAndEquity === cny(liabilities + equity)
    && close.balanceSheetWorkpaper.difference === cny(assets - liabilities - equity)
    && close.balanceSheetWorkpaper.items?.length === balanceItems.length + (balanceItems.some((item) => item.item === closePolicy.currentEarningsItem) ? 0 : 1)
    && close.balanceSheetWorkpaper.items.every((actual) => {
      const expected = balanceItems.find((row) => row.item === actual.item && row.group === actual.group);
      const base = expected?.amount ?? 0n;
      return fen(actual.mappedAmount) === base
        && fen(actual.currentEarnings) === (actual.item === closePolicy.currentEarningsItem ? profit : 0n)
        && fen(actual.amount) === base + (actual.item === closePolicy.currentEarningsItem ? profit : 0n);
    });
  return {
    ok: Boolean(trialMatches && trialTotalsMatch && auxiliaryMatches && agingMatches && cashMatches && incomeMatches && balanceMatches),
    closingDebit: cny(closingDebit), closingCredit: cny(closingCredit), ledgerNetChange: cny(ledgerNetChange),
    cashFlowNet: cny(cashFlowNet), profit: cny(profit), assets: cny(assets), liabilitiesAndEquity: cny(liabilities + equity),
    trialMatches, trialTotalsMatch, auxiliaryMatches, agingMatches, cashMatches, incomeMatches, balanceMatches,
    closingBalances: [...closing].map(([accountCode, row]) => ({ accountCode, debit: cny(row.debit), credit: cny(row.credit) })),
  };
}

function independentlyRecalculatedFixedAssets(fixed, previewedSources, closingBalances) {
  const byKind = new Map(previewedSources.map((source) => [source.kind, source]));
  const cards = previewRecords(byKind.get('fixed-assets'));
  const events = previewRecords(byKind.get('fixed-asset-events'));
  const sum = (values) => values.reduce((total, value) => total + value, 0n);
  const expectedAccounts = new Map();
  const expectedRows = cards.map((card) => {
    const related = events.filter((event) => event.assetId === card.assetId);
    const additions = sum(related.map((event) => fen(event.additionAmount)));
    const disposalCost = sum(related.map((event) => fen(event.disposalCost)));
    const disposalAccumulated = sum(related.map((event) => fen(event.disposalAccumulatedDepreciation)));
    const proceeds = sum(related.map((event) => fen(event.disposalProceeds)));
    const openingCost = fen(card.originalCost);
    const openingAccumulated = fen(card.openingAccumulatedDepreciation);
    const months = BigInt(card.usefulLifeYears) * 12n;
    const basis = openingCost - fen(card.residualValue);
    if (months <= 0n || basis < 0n || card.depreciationMethod !== 'straight-line-monthly'
      || card.additionConvention !== 'next-month' || card.disposalConvention !== 'after-current-depreciation'
      || card.finalPeriodConvention !== 'remaining-balance') throw new Error(`巡游固定资产政策无效：${card.assetId}`);
    let depreciation = 0n;
    if (basis > openingAccumulated) {
      if (card.depreciationRounding === 'exact') {
        if (basis % months !== 0n) throw new Error('exact 固定资产政策发生静默舍入');
        depreciation = basis / months;
      } else if (card.depreciationRounding === 'half-up-fen') depreciation = (basis * 2n + months) / (months * 2n);
      else throw new Error(`未知固定资产舍入政策：${card.depreciationRounding}`);
      const remaining = basis - openingAccumulated;
      if (depreciation > remaining) depreciation = remaining;
    }
    const closingCost = openingCost + additions - disposalCost;
    const closingAccumulated = openingAccumulated + depreciation - disposalAccumulated;
    const closingNet = closingCost - closingAccumulated;
    const disposalNet = disposalCost - disposalAccumulated;
    for (const [kind, accountCode, amount] of [
      ['cost', card.fixedAssetAccountCode, closingCost], ['accumulated-depreciation', card.accumulatedDepreciationAccountCode, closingAccumulated],
    ]) {
      const key = `${kind}\0${accountCode}`;
      expectedAccounts.set(key, (expectedAccounts.get(key) ?? 0n) + amount);
    }
    return {
      assetId: card.assetId, openingCost, additions, disposalCost, closingCost, openingAccumulated, depreciation,
      disposalAccumulated, closingAccumulated, openingNet: openingCost - openingAccumulated,
      suppliedOpeningNet: fen(card.openingNetBookValue), closingNet, disposalNet, proceeds,
      disposalDifference: proceeds - disposalNet, eventCount: related.length,
    };
  });
  const rowsMatch = fixed?.assets?.length === expectedRows.length && expectedRows.every((expected) => {
    const actual = fixed.assets.find((row) => row.assetId === expected.assetId);
    return actual && fen(actual.openingCost) === expected.openingCost && fen(actual.currentPeriodAdditions) === expected.additions
      && fen(actual.disposalCost) === expected.disposalCost && fen(actual.closingCost) === expected.closingCost
      && fen(actual.openingAccumulatedDepreciation) === expected.openingAccumulated && fen(actual.currentPeriodDepreciation) === expected.depreciation
      && fen(actual.disposalAccumulatedDepreciation) === expected.disposalAccumulated && fen(actual.closingAccumulatedDepreciation) === expected.closingAccumulated
      && fen(actual.openingNetBookValue) === expected.openingNet && fen(actual.suppliedOpeningNetBookValue) === expected.suppliedOpeningNet
      && fen(actual.closingNetBookValue) === expected.closingNet && fen(actual.disposalNetBookValue) === expected.disposalNet
      && fen(actual.disposalProceeds) === expected.proceeds && fen(actual.disposalModelDifference) === expected.disposalDifference
      && actual.eventIds.length === expected.eventCount && actual.costDifference === '0.00'
      && actual.accumulatedDepreciationDifference === '0.00' && actual.netBookValueDifference === '0.00';
  });
  const ledgerMatches = fixed?.accountReconciliations?.length === expectedAccounts.size && [...expectedAccounts].every(([key, expected]) => {
    const [kind, accountCode] = key.split('\0');
    const actual = fixed.accountReconciliations.find((row) => row.kind === kind && row.accountCode === accountCode);
    const trial = closingBalances.find((row) => row.accountCode === accountCode);
    if (!actual || !trial) return false;
    const ledgerBalance = kind === 'cost' ? fen(trial.debit) - fen(trial.credit) : fen(trial.credit) - fen(trial.debit);
    return fen(actual.calculatedClosing) === expected && fen(actual.ledgerBalance) === ledgerBalance
      && fen(actual.difference) === expected - ledgerBalance && actual.conserved === (expected === ledgerBalance);
  });
  const totalsMatch = fixed?.totals?.openingCost === cny(sum(expectedRows.map((row) => row.openingCost)))
    && fixed.totals.currentPeriodAdditions === cny(sum(expectedRows.map((row) => row.additions)))
    && fixed.totals.disposalCost === cny(sum(expectedRows.map((row) => row.disposalCost)))
    && fixed.totals.closingCost === cny(sum(expectedRows.map((row) => row.closingCost)))
    && fixed.totals.currentPeriodDepreciation === cny(sum(expectedRows.map((row) => row.depreciation)))
    && fixed.totals.closingAccumulatedDepreciation === cny(sum(expectedRows.map((row) => row.closingAccumulated)))
    && fixed.totals.closingNetBookValue === cny(sum(expectedRows.map((row) => row.closingNet)))
    && fixed.totals.disposalModelDifference === cny(sum(expectedRows.map((row) => row.disposalDifference)));
  return {
    ok: Boolean(rowsMatch && ledgerMatches && totalsMatch && fixed?.conserved === true
      && fixed.externalPosting === false && fixed.ledgerWriteback === false && fixed.voucherGeneration === false && fixed.taxDepreciationConclusion === false),
    rowsMatch, ledgerMatches, totalsMatch,
    currentPeriodDepreciation: cny(sum(expectedRows.map((row) => row.depreciation))),
    closingCost: cny(sum(expectedRows.map((row) => row.closingCost))),
    closingAccumulated: cny(sum(expectedRows.map((row) => row.closingAccumulated))),
    closingNet: cny(sum(expectedRows.map((row) => row.closingNet))),
    disposalDifference: cny(sum(expectedRows.map((row) => row.disposalDifference))),
  };
}

function reviewDrafts(result, reason, reviewer = '财务巡游复核员') {
  // Business controls only. The host derives issueId/fingerprint/issueRevision/decidedAt.
  return (result?.issues ?? []).filter((issue) => issue.status === 'pending' && issue.resolution === 'review')
    .map(() => ({ decision: 'reviewed', reviewer, reason }));
}

function currentReviewMatches(result, revision, reviewer = '财务巡游复核员') {
  const issues = result?.issues ?? [];
  return issues.length > 0 && issues.every((issue) => issue.revision === revision && issue.status === 'reviewed')
    && result?.reviewSummary?.revision === revision
    && result.reviewSummary.pendingCount === 0 && result.reviewSummary.rejectedCount === 0
    && result.reviewSummary.reviseRequiredCount === 0 && result.reviewSummary.readyForFinalDelivery === true
    && issues.every((issue) => result.reviewDecisions.some((decision) =>
      decision.exceptionId === issue.id && decision.fingerprint === issue.fingerprint
      && decision.revision === revision && decision.decision === 'reviewed'
      && decision.reviewer === reviewer && Number.isSafeInteger(decision.decidedAt)));
}

function professionalTaskMetadata(task) {
  if (!task?.prompt?.startsWith('myagent:professional-pack-task:v1:')) return undefined;
  try {
    return JSON.parse(task.prompt.slice('myagent:professional-pack-task:v1:'.length));
  } catch {
    return undefined;
  }
}

function professionalTaskInput(task) {
  return professionalTaskMetadata(task)?.input;
}

async function assertPreflightContract(evaluate, check, expected) {
  const task = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>t.result?.outputs?.preflight?.preflightOnly===true).sort((a,b)=>b.createdAt-a.createdAt)[0])`);
  const output = task?.result?.outputs?.preflight;
  const finalStep = Object.values(task?.checkpoint?.stepOutputs ?? {}).at(-1);
  const serialized = JSON.stringify(output);
  check('财务预检仅暴露聚合 sources/counts/issueCounts/conservation 且无 result/checkpoint', output?.preflightOnly === true
    && output.result === undefined && finalStep && finalStep.checkpoint === undefined
    && output.sources?.length === expected.sources && output.counts?.sources === expected.sources
    && output.counts?.records === expected.records && output.counts?.accounts === expected.accounts
    && output.counts?.openingBalances === expected.openingBalances && output.counts?.voucherLines === expected.voucherLines
    && Array.isArray(output.issueCounts) && output.conservation?.allConserved === true
    && output.sources.every((source) => Object.keys(source).sort().join(',') === 'id,kind,recordCount')
    && output.issueCounts.every((issue) => Object.keys(issue).sort().join(',') === 'code,count')
    && expected.forbidden.every((text) => !serialized.includes(text)), {
    counts: output?.counts, conservation: output?.conservation, hasResult: output?.result !== undefined,
    hasEngineCheckpoint: finalStep?.checkpoint !== undefined,
  });
}

async function pathMissing(target) {
  try {
    await fs.access(target);
    return false;
  } catch {
    return true;
  }
}

function taskGrantIds(task) {
  const direct = Array.isArray(task?.grantIds) ? task.grantIds : [];
  let metadata = [];
  if (task?.prompt?.startsWith('myagent:professional-pack-task:v1:')) {
    try {
      const parsed = JSON.parse(task.prompt.slice('myagent:professional-pack-task:v1:'.length));
      metadata = Array.isArray(parsed?.grantIds) ? parsed.grantIds : [];
    } catch { /* A real task without readable metadata cannot supply expiry grants. */ }
  }
  return [...new Set([...direct, ...metadata].filter((id) => typeof id === 'string' && id))];
}

async function selectFinanceTask(evaluate, taskId) {
  const changed = await setNativeValue(evaluate, 'select[aria-label="职业包历史任务"]', taskId);
  if (!changed) throw new Error('财务工作区缺少真实历史任务选择器');
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await evaluate(`document.querySelector('select[aria-label="职业包历史任务"]')?.value===${JSON.stringify(taskId)}`)) {
      await sleep(500);
      return;
    }
    await sleep(100);
  }
  throw new Error(`未能选择财务父任务 ${taskId}`);
}

function workbookRows(sheet) {
  const rows = [];
  sheet?.eachRow((row, rowNumber) => {
    if (rowNumber <= 1) return;
    // Wide sheets prepend a non-business continuation marker so the sheet name
    // stays visible on horizontal print pages; it is not a data row.
    const first = String(row.getCell(1).value ?? '');
    if (first.startsWith('工作表：') && first.includes('（续表标识）')) return;
    rows.push(row);
  });
  return rows;
}

function stringCell(cell, value) {
  return cell?.value === value && cell?.type === ExcelJS.ValueType.String;
}

async function runFixedAssetCloseTour(context, structuralClosePolicy) {
  const { documentsDir, check, sha256, evaluate, saveSample, release } = context;
  const closePolicy = fixedClosePolicy(structuralClosePolicy);
  const ruleResourceBasis = financeRuleBasis(release);
  const sources = fixedFinanceSources(documentsDir);
  const authorizedFiles = Object.values(FINANCE_FILES).map((name) => path.join(documentsDir, name));
  const sourcePaths = sources.map((source) => source.path);
  const sourceHashes = new Map(await Promise.all(authorizedFiles.map(async (sourcePath) => [sourcePath, sha256(await fs.readFile(sourcePath))])));
  const input = { title: '财务固定资产折旧处置真实界面巡游', period: JANUARY, sources, closePolicy };
  const calculated = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'run-reconciliation',
    viewIds: ['source-configuration', 'accounting-close'], emptyFormCheck: false, formCheck: true,
    preflightActionId: 'finance-preflight-action', preflightNoCheckpoint: true,
    preflightExpectedTexts: ['受理预检聚合摘要', '静态问题代码计数', '已读取安全来源概况'],
    preflightForbiddenTexts: ['FA-1', '1200.00', '1260.00', '1090.00', 'resultFingerprint'],
    input, sourcePickerId: 'source-files', sourceFileName: FINANCE_FILES.accounts,
    resultViewLabel: '期末结账与报表底稿', expectedTexts: ['2690.00', '140.00', '2360.00', 'FA-1', '1260.00'],
    screenshotName: 'finance-cn-ui-fixed-assets-run',
  });
  await assertPreflightContract(evaluate, check, {
    sources: 8, records: 43, accounts: 8, openingBalances: 8, voucherLines: 18,
    forbidden: ['FA-1', '1200.00', '1260.00', '1090.00', documentsDir, ...sourcePaths, 'resultFingerprint'],
  });
  const first = engineResult(calculated, 'reconciled');
  const close = first?.accountingClose;
  const previewed = calculated.result?.outputs?.previewed?.sources;
  check('财务固定资产扩表仍只使用启动前授权的六份真实 XLSX 的八个来源配置', first?.sources?.length === 8
    && new Set(first.sources.map((source) => source.path)).size === 6
    && first.sources.every((source) => authorizedFiles.includes(source.path) && source.provenance?.sha256 === sourceHashes.get(source.path))
    && previewed?.length === 8 && previewed.map((source) => source.table?.totalRows).join(',') === '3,3,3,9,9,19,2,3'
    && first.sources.map((source) => source.recordCount).join(',') === '2,2,2,8,8,18,1,2', {
    sources: first?.sources?.map((source) => ({ kind: source.kind, sheet: source.sheet, records: source.recordCount })),
  });
  const independent = independentlyRecalculatedClose(close, previewed ?? [], closePolicy);
  check('财务固定资产扩展六来源 BigInt 独立复算试算/现金/报表', independent.ok
    && independent.closingDebit === '2690.00' && independent.closingCredit === '2690.00'
    && independent.ledgerNetChange === '-110.00' && independent.cashFlowNet === '-110.00'
    && independent.profit === '140.00' && independent.assets === '2360.00' && independent.liabilitiesAndEquity === '2360.00'
    && close?.conserved === true && close.exceptions?.length === 0, independent);
  const fixedIndependent = independentlyRecalculatedFixedAssets(close?.fixedAssets, previewed ?? [], independent.closingBalances ?? []);
  check('财务固定资产卡片/追加/处置以 BigInt 分独立复算并逐科目勾稽', fixedIndependent.ok
    && fixedIndependent.currentPeriodDepreciation === '10.00' && fixedIndependent.closingCost === '1260.00'
    && fixedIndependent.closingAccumulated === '170.00' && fixedIndependent.closingNet === '1090.00'
    && fixedIndependent.disposalDifference === '-20.00', fixedIndependent);

  const sensitiveTask = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'deliver-sensitive-results', viewIds: ['sensitive-delivery'],
    input: {
      expectedFingerprint: first.resultFingerprint, ruleResourceBasis,
      delivery: { mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
    },
    resultViewLabel: '独立敏感底稿交付', expectedTexts: SENSITIVE_NAMES.slice(0, 3),
    screenshotName: 'finance-cn-ui-fixed-assets-sensitive-draft',
  });
  const sensitivePlan = sensitiveTask.result?.outputs?.prepared?.delivery;
  const sensitivePublished = sensitiveTask.result?.outputs?.published;
  const sensitiveArchivePath = sensitivePublished?.archive?.path;
  check('财务固定资产敏感草稿使用双授权并真实发布独立 generation', sensitivePlan?.mode === 'draft'
    && sensitivePlan.scope === 'sensitive-detail' && sensitivePlan.resultFingerprint === first.resultFingerprint
    && sensitivePublished?.published === true && sensitivePublished.mode === 'draft'
    && sensitivePublished.externalSubmission === false && sensitiveArchivePath, sensitivePublished?.generationId);
  const sensitiveEntries = unzipSync(await fs.readFile(sensitiveArchivePath));
  const sensitiveDocx = decoder.decode(unzipSync(sensitiveEntries['TEST-ONLY-财务敏感结账底稿.docx'])['word/document.xml']);
  const sensitiveWorkbook = new ExcelJS.Workbook();
  await sensitiveWorkbook.xlsx.load(sensitiveEntries['财务敏感结账底稿.xlsx']);
  const fixedRows = workbookRows(sensitiveWorkbook.getWorksheet('固定资产折旧处置'));
  const ledgerRows = workbookRows(sensitiveWorkbook.getWorksheet('固定资产总账勾稽'));
  check('财务固定资产真实敏感 DOCX/XLSX 含折旧处置、来源和总账差额', fixedRows.length === 1 && ledgerRows.length === 2
    && ['FA-1', '1260.00', '170.00', '1090.00', '-20.00'].every((text) => fixedRows[0].getCell(1).value === text || String(fixedRows[0].values).includes(text))
    && ledgerRows.every((row) => String(row.values).includes('0.00') && String(row.values).includes('是'))
    && ['固定资产卡片', '1200.00', '300.00', '240.00', '1260.00', '10.00', '1090.00', '不形成税务折旧结论']
      .every((text) => sensitiveDocx.includes(text)), { fixedRows: fixedRows.length, ledgerRows: ledgerRows.length });

  const ordinaryTask = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'deliver-results', viewIds: ['reconciliation-results'],
    input: { expectedFingerprint: first.resultFingerprint, ruleResourceBasis, delivery: { mode: 'draft', scope: 'redacted-summary' } }, resultViewLabel: '历史成果',
    expectedTexts: ['已交付文件', ...ORDINARY_NAMES.slice(0, 3)], screenshotName: 'finance-cn-ui-fixed-assets-redacted-draft',
  });
  const ordinaryPublished = ordinaryTask.result?.outputs?.published;
  const ordinaryArchivePath = ordinaryPublished?.archive?.path;
  const ordinaryEntries = unzipSync(await fs.readFile(ordinaryArchivePath));
  const ordinaryRunText = decoder.decode(ordinaryEntries['run.json']);
  const ordinaryRun = JSON.parse(ordinaryRunText);
  const ordinaryWorkbook = new ExcelJS.Workbook();
  await ordinaryWorkbook.xlsx.load(ordinaryEntries['财务脱敏摘要.xlsx']);
  const ordinaryRows = workbookRows(ordinaryWorkbook.getWorksheet('脱敏摘要'));
  check('财务固定资产普通草稿只新增聚合计数/布尔状态且不含卡片金额身份', ordinaryRun?.result?.counts?.fixedAssetCards === 1
    && ordinaryRun.result.counts.fixedAssetEvents === 2 && ordinaryRun.result.conservation?.fixedAssets === true
    && ordinaryRun.result.conservation.fixedAssetLedger === true
    && ['FA-1', '1200.00', '1260.00', '1090.00', '-20.00', documentsDir, ...sourcePaths]
      .every((text) => !ordinaryRunText.includes(text))
    && ordinaryRows.some((row) => row.getCell(1).value === '固定资产卡片数' && row.getCell(2).value === 1)
    && ordinaryRows.some((row) => row.getCell(1).value === '固定资产追加/处置记录数' && row.getCell(2).value === 2)
    && ordinaryRows.some((row) => row.getCell(1).value === '固定资产总账勾稽' && stringCell(row.getCell(2), '通过')),
  ordinaryRun?.result?.counts);
  await saveSample('financeFixedAssetSensitiveArchive', sensitiveArchivePath, 'TEST-ONLY-财务固定资产敏感底稿-v1.zip');
  return { sensitiveArchivePath, ordinaryArchivePath, independent, fixedIndependent };
}

function taxonomyMonthEndPolicy(basePolicy) {
  const itemByAccount = {
    '1001': 'monetary-funds', '1122': 'accounts-receivable', '2202': 'accounts-payable',
    '4001': 'paid-in-capital', '6001': 'operating-revenue', '6601': 'admin-expenses',
    '1601': 'fixed-assets', '1602': 'fixed-assets',
  };
  return {
    ...structuredClone(basePolicy), taxonomy: 'prc-general-v1', currentEarningsItem: 'retained-earnings',
    statementMappings: basePolicy.statementMappings.map((mapping) => ({ ...mapping, item: itemByAccount[mapping.accountCode] ?? mapping.item })),
    cashFlowItems: basePolicy.cashFlowItems.map((item) => ({ ...item, category: 'operating' })),
    indirectAdjustments: [
      { label: '折旧加回', amount: '10.00', sourceRefs: [{ sourceId: 'vouchers-source', sheet: '凭证', cell: 'A2', address: '凭证!A2' }] },
      { label: '经营性应收项目增加', amount: '-170.00', sourceRefs: [{ sourceId: 'vouchers-source', sheet: '凭证', cell: 'A4', address: '凭证!A4' }] },
    ],
  };
}

async function runTaxonomyUnverifiedMonthEndTour(context, basePolicy) {
  const { documentsDir, check, saveSample, sha256 } = context;
  const closePolicy = taxonomyMonthEndPolicy(basePolicy);
  const sources = closeFinanceSources(documentsDir).map((source) => source.kind === 'vouchers'
    ? {
      ...source,
      range: 'A1:L11',
      mapping: { ...source.mapping, columns: { ...source.mapping.columns, verified: 'L' } },
    }
    : source);
  const input = { title: '财务 1.8 未验真月结三表真实巡游', period: JANUARY, sources, closePolicy };
  const calculated = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'run-reconciliation',
    viewIds: ['source-configuration', 'accounting-close'], input,
    sourcePickerId: 'source-files', sourceFileName: FINANCE_FILES.vouchers,
    resultViewLabel: '期末结账与报表底稿', expectedTexts: ['1520.00', '170.00', '1390.00'],
    screenshotName: 'finance-cn-ui-taxonomy-unverified-run',
  });
  const result = engineResult(calculated, 'reconciled');
  const close = result?.accountingClose;
  check('财务 1.8 未验真材料仍可形成守恒月结三表但不能 final', close?.conserved === true
    && result.issues.filter((issue) => issue.code === 'UNVERIFIED_MATERIAL').length === 1
    && result.reviewSummary?.readyForFinalDelivery === false
    && close.balanceSheetStatement?.totalAssets?.closing === '1390.00'
    && close.balanceSheetStatement?.totalAssets?.opening === '1200.00'
    && close.balanceSheetStatement?.openingDifference === '0.00'
    && close.balanceSheetStatement?.lines?.find((line) => line.item === 'total-assets')?.closing === '1390.00'
    && close.incomeStatementStatement?.lines?.find((line) => line.item === 'operating-profit')?.closing === '170.00'
    && close.incomeStatementStatement?.lines?.find((line) => line.item === 'net-profit')?.closing === '170.00'
    && close.cashFlowStatement?.indirect?.operatingCashFlow === '10.00'
    && close.cashFlowStatement?.indirect?.difference === '0.00'
    && close.cashFlowStatement?.indirect?.conserved === true, {
    issues: result.issues, reviewSummary: result.reviewSummary,
  });

  const delivered = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'deliver-sensitive-results', viewIds: ['sensitive-delivery'],
    input: {
      resourceDisposition: 'test-only',
      delivery: {
        mode: 'draft', scope: 'sensitive-detail',
        sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
      },
    },
    resultViewLabel: '独立敏感底稿交付',
    expectedTexts: ['财务敏感结账底稿.docx', '财务敏感结账底稿.pdf', '财务敏感结账底稿.xlsx'],
    screenshotName: 'finance-cn-ui-taxonomy-unverified-draft',
  });
  const outputs = delivered.result?.outputs;
  const published = outputs?.published;
  const archivePath = published?.archive?.path;
  if (!archivePath) throw new Error('未验真月结没有真实 ZIP');
  const entries = unzipSync(await fs.readFile(archivePath));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(entries['财务敏感结账底稿.xlsx']);
  const findRow = (sheetName, label, column = 1) => workbookRows(workbook.getWorksheet(sheetName))
    .find((row) => String(row.getCell(column).value) === label);
  const cell = (sheetName, label, column, labelColumn = 1) => findRow(sheetName, label, labelColumn)?.getCell(column).value;
  check('财务 1.8 未验真月结真实 XLSX 含逐值三表、非零间接法和附注勾稽', outputs?.prepared?.delivery?.review?.readyForFinalDelivery === false
    && published?.published === true && published?.externalSubmission === false
    && cell('资产负债表底稿(三表)', '流动资产合计', 5, 2) === '1390.00'
    && cell('资产负债表底稿(三表)', '流动资产合计', 6, 2) === '1200.00'
    && cell('资产负债表底稿(三表)', '资产总计', 5, 2) === '1390.00'
    && cell('资产负债表底稿(三表)', '资产总计', 6, 2) === '1200.00'
    && cell('利润表底稿(多步式)', '营业利润', 4, 2) === '170.00'
    && cell('利润表底稿(多步式)', '净利润', 4, 2) === '170.00'
    && cell('现金流量表(三分类)', '经营活动产生的现金流量', 4) === '10.00'
    && cell('间接法补充资料', '折旧加回', 2) === '10.00'
    && cell('间接法补充资料', '经营性应收项目增加', 2) === '-170.00'
    && cell('间接法补充资料', '与直接法差额', 2) === '0.00'
    && cell('附注 note-2', '-365–0天', 2) === '180.00'
    && cell('附注 note-2', '1–30天', 2) === '200.00'
    && cell('附注 note-3', '-365–0天', 2) === '20.00'
    && cell('附注 note-3', '1–30天', 2) === '300.00', {
    sheets: workbook.worksheets.map((sheet) => sheet.name),
    review: outputs?.prepared?.delivery?.review,
  });
  await saveSample('financeTaxonomyUnverifiedArchive', archivePath, 'TEST-ONLY-财务未验真月结三表-draft.zip');
  const archiveHash = sha256(await fs.readFile(archivePath));
  if (process.env.MYAGENT_FINANCE_TOUR_TAXONOMY_ONLY === '1') {
    const grantIds = taskGrantIds(calculated);
    const historyFiles = [...new Set([archivePath, ...(published?.artifacts ?? []).map((artifact) => artifact.path).filter(Boolean)])];
    const historyHashes = new Map();
    for (const filePath of historyFiles) historyHashes.set(filePath, sha256(await fs.readFile(filePath)));
    context.financeTourState = {
      historyTaskId: delivered.id,
      historyFiles,
      historyHashes,
      revokeRelease: context.updateReleases.at(-1),
      expireRun: async () => {
        const current = await context.active('finance-cn');
        return context.evaluate(`window.electron.professionalPackRun({requestId:'portal-finance-taxonomy-expired',packId:'finance-cn',executionId:'finance-run',operation:'run',input:${JSON.stringify({
          ...input, operation: 'run', requestId: 'portal-finance-taxonomy-expired', revision: 1,
        })},grantIds:${JSON.stringify(grantIds)},actionId:'run-reconciliation',expectedOrigin:${JSON.stringify(current.origin)}})`);
      },
    };
  }
  return { archivePath, archiveHash };
}

async function runFinancialWorkbenchTour(context) {
  const { check, saveSample, sha256 } = context;
  const workbench = {
    calculator: 'investment',
    input: { discountRate: '0.1', cashflows: ['-1000', '500', '600'] },
    solve: { output: 'investment.npv', target: '0', parameter: 'investment.discountRate' },
    scenarios: [{ id: 'lower-rate', label: '较低折现率', overrides: { 'investment.discountRate': '0.05' } }],
    sensitivity: { parameter: 'investment.discountRate', values: ['0.05', '0.1', '0.2'] },
  };
  const task = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'run-financial-workbench', viewIds: ['financial-workbench'],
    input: { workbench }, resultViewLabel: 'CPA 财管工作台',
    expectedTexts: ['investment.npv', '0.063941', '财管工作台计算底稿.docx', '财管工作台计算底稿.pdf', '财管工作台计算底稿.xlsx'],
    screenshotName: 'finance-cn-ui-financial-workbench',
  });
  const outputs = task.result?.outputs;
  const metadata = professionalTaskMetadata(task);
  const result = outputs?.workbench?.workbench;
  check('财务 1.9 独立工作台真实反求、情景、敏感性且无月结 checkpoint 或发布 generation', metadata?.actionId === 'run-financial-workbench'
    && metadata?.executionId === 'finance-workbench-preflight'
    && result?.solve?.status === 'solved'
    && result.solve.verifiedValue === '0' && result.solve.residual === '0'
    && result.scenarioRows?.[0]?.value === '20.41' && result.sensitivityRows?.length === 3
    && task.checkpoint?.stepOutputs?.['run-financial-workbench']?.checkpoint === undefined
    && outputs?.published === undefined && outputs?.recorded === undefined, {
    solve: result?.solve, scenarios: result?.scenarioRows, sensitivity: result?.sensitivityRows,
  });
  const documentPath = outputs?.document?.artifact?.path;
  const artifactStatus = await context.evaluate(`(()=>{const text=document.body.innerText;return {generated:text.includes('宿主已生成文件'),planned:text.includes('待生成计划'),sample:text.slice(-800)}})()`);
  check('财务 1.9 工作台真实文件显示为宿主已生成而非待生成计划', artifactStatus?.generated === true
    && artifactStatus?.planned === false, artifactStatus);
  const pdfPath = outputs?.pdf?.artifact?.path;
  const workbookPath = outputs?.workbook?.artifact?.path;
  if (!documentPath || !pdfPath || !workbookPath) throw new Error('财管工作台缺少真实导出文件');
  const docxText = decoder.decode(unzipSync(await fs.readFile(documentPath))['word/document.xml']);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(workbookPath);
  check('财务 1.9 工作台导出真实 DOCX/PDF/XLSX 含公式、反求和敏感性', docxText.includes('公式变形与反求')
    && docxText.includes('敏感性分析') && docxText.includes('不生成发布 generation')
    && Buffer.from(await fs.readFile(pdfPath)).subarray(0, 4).toString() === '%PDF'
    && workbook.worksheets.map((sheet) => sheet.name).join(',') === '计算摘要,公式追溯,反求,情景比较,敏感性分析,声明'
    && workbook.getWorksheet('计算摘要')?.getCell('C2').value === '-49.59', {
    documentPath, pdfPath, workbookPath,
  });
  await saveSample('financeWorkbenchWorkbook', workbookPath, '财管工作台计算底稿.xlsx');
  await saveSample('financeWorkbenchDocument', documentPath, '财管工作台计算底稿.docx');
  await saveSample('financeWorkbenchPdf', pdfPath, '财管工作台计算底稿.pdf');

  const runLeverageCase = async ({ id, workbench: leverageWorkbench, expectedSolve, expectedTexts, expectedWarnings = [] }) => {
    const leverageTask = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'run-financial-workbench', viewIds: ['financial-workbench'],
      input: { workbench: {
        ...leverageWorkbench,
        scenarios: leverageWorkbench.scenarios ?? [],
        sensitivity: leverageWorkbench.sensitivity ?? '',
      } }, resultViewLabel: 'CPA 财管工作台',
      expectedTexts: [...expectedTexts, '财管工作台计算底稿.docx', '财管工作台计算底稿.xlsx'],
      screenshotName: `finance-cn-ui-leverage-${id}`,
    });
    const leverageOutputs = leverageTask.result?.outputs;
    const leverageResult = leverageOutputs?.workbench?.workbench;
    const metadata = professionalTaskMetadata(leverageTask);
    check(`财务 1.10 杠杆 ${id} 在真实 UI 反求且不进入月结或发布历史`, metadata?.actionId === 'run-financial-workbench'
      && metadata?.executionId === 'finance-workbench-preflight'
      && Object.entries(expectedSolve).every(([key, value]) => leverageResult?.solve?.[key] === value)
      && expectedWarnings.every((warning) => leverageResult?.warnings?.includes(warning))
      && leverageTask.checkpoint?.stepOutputs?.['run-financial-workbench']?.checkpoint === undefined
      && leverageOutputs?.published === undefined && leverageOutputs?.recorded === undefined, {
      solve: leverageResult?.solve, warnings: leverageResult?.warnings,
    });
    const paths = {
      document: leverageOutputs?.document?.artifact?.path,
      pdf: leverageOutputs?.pdf?.artifact?.path,
      workbook: leverageOutputs?.workbook?.artifact?.path,
    };
    if (!paths.document || !paths.pdf || !paths.workbook) throw new Error(`杠杆 ${id} 缺少真实导出文件`);
    const docxText = decoder.decode(unzipSync(await fs.readFile(paths.document))['word/document.xml']);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(paths.workbook);
    const solveRow = workbookRows(workbook.getWorksheet('反求'))[0];
    const traceRows = workbookRows(workbook.getWorksheet('公式追溯'));
    const declarationRows = workbookRows(workbook.getWorksheet('声明'));
    check(`财务 1.10 杠杆 ${id} 真实文件逐单元格保存解、回代、残差、验证与原因`, docxText.includes(expectedSolve.status)
      && docxText.includes('验证') && expectedTexts.every((value) => docxText.includes(value))
      && expectedWarnings.every((warning) => docxText.includes(warning)
        && declarationRows.some((row) => row.getCell(2).value === warning))
      && solveRow?.getCell(4).value === expectedSolve.status
      && (expectedSolve.value === null || stringCell(solveRow?.getCell(5), expectedSolve.value))
      && (expectedSolve.verifiedValue === null || stringCell(solveRow?.getCell(6), expectedSolve.verifiedValue))
      && (expectedSolve.residual === undefined || stringCell(solveRow?.getCell(7), expectedSolve.residual))
      && (expectedSolve.verification === undefined || stringCell(solveRow?.getCell(8), expectedSolve.verification))
      && (expectedSolve.status !== 'non-unique' || String(solveRow?.getCell(10).value).includes('连续无穷解'))
      && traceRows.some((row) => row.getCell(2).value === leverageResult?.solve?.expression)
      && Buffer.from(await fs.readFile(paths.pdf)).subarray(0, 4).toString() === '%PDF', {
      paths, solveRow: solveRow?.values, warnings: declarationRows.map((row) => row.values),
    });
    await saveSample(`financeLeverage_${id}_Document`, paths.document, `财管杠杆-${id}-计算底稿.docx`);
    await saveSample(`financeLeverage_${id}_Pdf`, paths.pdf, `财管杠杆-${id}-计算底稿.pdf`);
    await saveSample(`financeLeverage_${id}_Workbook`, paths.workbook, `财管杠杆-${id}-计算底稿.xlsx`);
  };

  await runLeverageCase({
    id: 'dfl-exact',
    workbench: {
      calculator: 'leverage', input: { ebit: '1000', fixedOperatingCosts: '500', interestExpense: '0' },
      solve: { output: 'leverage.financialLeverage', target: '1.25', parameter: 'leverage.interestExpense' },
      sensitivity: { parameter: 'leverage.interestExpense', values: ['0', '200', '400'], output: 'leverage.financialLeverage' },
    },
    expectedSolve: { status: 'solved', value: '200', verifiedValue: '1.25', residual: '0', verification: 'exact' },
    expectedTexts: ['solved', '200', '1.25', 'exact'],
  });
  await runLeverageCase({
    id: 'dtl-rounded',
    workbench: {
      calculator: 'leverage', input: { ebit: '1000', fixedOperatingCosts: '0', interestExpense: '100' },
      solve: { output: 'leverage.totalLeverage', target: '1.666667', parameter: 'leverage.fixedOperatingCosts' },
    },
    expectedSolve: { status: 'solved', value: '500.0003', verifiedValue: '1.6666665', residual: '-0.0000005', verification: 'rounded-residual' },
    expectedTexts: ['500.0003', '1.6666665', '-0.0000005', 'rounded-residual'],
  });
  await runLeverageCase({
    id: 'dfl-non-unique',
    workbench: {
      calculator: 'leverage', input: { ebit: '0', fixedOperatingCosts: '500', interestExpense: '100' },
      solve: { output: 'leverage.financialLeverage', target: '0', parameter: 'leverage.interestExpense' },
    },
    expectedSolve: { status: 'non-unique', value: null, verifiedValue: null },
    expectedTexts: ['non-unique', '连续无穷解', 'EBIT 为零', '税前利润为负'],
    expectedWarnings: ['EBIT 为零，经营杠杆无意义', '税前利润为负，财务杠杆为负值，解释时需谨慎'],
  });
  await context.evaluate(`document.querySelector('[data-testid="declarative-pack-workspace"]')?.scrollIntoView({block:'end'});true`);
  await context.screenshot('finance-cn-ui-financial-workbench-results');
  return { workbookPath, workbookHash: sha256(await fs.readFile(workbookPath)) };
}

async function runPriorPeriodComparisonTour(context, basePolicy) {
  const { documentsDir, check, release, sha256, saveSample } = context;
  const closePolicy = structuredClone(basePolicy);
  closePolicy.taxonomy = 'prc-general-v1';
  closePolicy.currentEarningsItem = 'retained-earnings';
  const itemByAccount = {
    '1001': 'monetary-funds', '1122': 'accounts-receivable', '2202': 'accounts-payable',
    '4001': 'paid-in-capital', '6001': 'operating-revenue', '6601': 'admin-expenses',
  };
  closePolicy.statementMappings = closePolicy.statementMappings.map((mapping) => ({
    ...mapping, item: itemByAccount[mapping.accountCode] ?? mapping.item,
  }));
  closePolicy.cashFlowItems = closePolicy.cashFlowItems.map((item) => ({ ...item, category: 'operating' }));
  const fixture = priorPeriodTourFixture(documentsDir, closePolicy);
  const sourcePaths = fixture.sources.map((source) => source.path);
  const input = {
    title: '财务真实比较期三表与同比界面巡游', period: JANUARY, sources: fixture.sources, closePolicy,
    priorPeriodActivity: fixture.priorPeriodActivity,
  };
  const calculated = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'run-reconciliation',
    viewIds: ['source-configuration', 'accounting-close'], emptyFormCheck: false, formCheck: true,
    input, sourcePickerId: 'source-files', sourceFileName: FINANCE_FILES.accounts,
    resultViewLabel: '期末结账与报表底稿', expectedTexts: ['year-over-year', '170.00'],
    screenshotName: 'finance-cn-ui-prior-period-comparison-run',
  });
  const first = engineResult(calculated, 'reconciled');
  const close = first?.accountingClose;
  const previewed = calculated.result?.outputs?.previewed?.sources;
  const independent = independentlyRecalculatedClose(close, previewed ?? [], closePolicy);
  const cents = (value) => BigInt(String(value).replace('.', ''));
  const priorNetCents = cents('1000.00') - cents('600.00') - cents('100.00');
  const currentNetCents = cents(close.incomeStatementStatement.netProfit);
  const deltaCents = currentNetCents - priorNetCents;
  const rateMillion = deltaCents * 1_000_000n / priorNetCents;
  const priorCashCents = cents('100.00') - cents('30.00') - cents('20.00') - cents('0.00');
  const currentCashCents = cents(close.cashFlowStatement.netIncrease);
  check('财务比较期八来源用 BigInt 分独立复算净利润、现金流和变动率', independent.ok
    && priorNetCents === 30_000n && currentNetCents === 17_000n && deltaCents === -13_000n && rateMillion === -433_333n
    && priorCashCents === 5_000n && currentCashCents - priorCashCents === -4_000n
    && close.comparison?.kind === 'year-over-year' && close.comparison?.status === 'available'
    && close.incomeStatementStatement.lines.find((line) => line.item === 'net-profit')?.comparison
      ?.prior === '300.00'
    && close.incomeStatementStatement.lines.find((line) => line.item === 'net-profit')?.comparison
      ?.delta === '-130.00'
    && close.cashFlowStatement.netIncreaseComparison?.rate === '-0.800000'
    && first.sources?.length === 8 && previewed?.map((source) => source.table?.totalRows).join(',') === '3,3,3,7,7,11,13,5'
    && sourcePaths.every((sourcePath) => first.sources.some((source) => source.path === sourcePath)), {
    priorNetCents: String(priorNetCents), currentNetCents: String(currentNetCents), rateMillion: String(rateMillion),
    independent,
  });
  const sensitiveNames = ['财务敏感结账底稿.docx', '财务敏感结账底稿.pdf', '财务敏感结账底稿.xlsx', 'run.json', 'manifest.json'];
  const reviewAndDeliver = async (result, screenshotName) => {
    const reviewedTask = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'submit-review', viewIds: ['human-review'],
      input: { decisions: reviewDrafts(result, '已核对比较期来源、双期金额和当前异常') },
      resultViewLabel: '期末结账与报表底稿', expectedTexts: ['170.00'],
      screenshotName: `${screenshotName}-reviewed`,
    });
    const reviewed = engineResult(reviewedTask, 'reviewed');
    const deliveredTask = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'deliver-sensitive-results', viewIds: ['sensitive-delivery'],
      input: {
        expectedFingerprint: reviewed.resultFingerprint,
        ruleResourceBasis: { kind: 'rule-free-deterministic', reason: '比较期扩展口径仅依据显式来源和当前重算，不绑定生产聚合规则' },
        delivery: { mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
      },
      resultViewLabel: '独立敏感底稿交付', expectedTexts: sensitiveNames.slice(0, 3), screenshotName,
    });
    return { reviewed, outputs: deliveredTask.result?.outputs };
  };
  const initialDelivery = await reviewAndDeliver(first, 'finance-cn-ui-prior-period-sensitive');
  const initialArchivePath = initialDelivery.outputs?.published?.archive?.path;
  const initialArchiveHash = sha256(await fs.readFile(initialArchivePath));
  const initialEntries = unzipSync(await fs.readFile(initialArchivePath));
  const initialWorkbook = new ExcelJS.Workbook();
  await initialWorkbook.xlsx.load(initialEntries['财务敏感结账底稿.xlsx']);
  const initialRows = workbookRows(initialWorkbook.getWorksheet('利润表底稿(多步式)'));
  const initialNet = initialRows.find((row) => row.getCell(2).value === '净利润');
  const initialManifest = JSON.parse(decoder.decode(initialEntries['manifest.json']));
  check('财务比较期敏感 DOCX/PDF/XLSX/run/manifest 逐单元格呈现双期与同比', initialDelivery.outputs?.published?.published === true
    && initialDelivery.outputs.prepared.delivery.resultFingerprint === initialDelivery.reviewed.resultFingerprint
    && initialManifest.resultFingerprint === initialDelivery.reviewed.resultFingerprint
    && initialManifest.generatorVersion === `finance-cn-${release.manifest.version}`
    && initialNet?.getCell(4).value === '170.00' && initialNet?.getCell(5).value === '300.00'
    && initialNet?.getCell(6).value === '-130.00' && initialNet?.getCell(7).value === '-43.333300%'
    && initialEntries['财务敏感结账底稿.docx']?.length > 0 && initialEntries['财务敏感结账底稿.pdf']?.length > 0, {
    generationId: initialDelivery.outputs?.published?.generationId,
  });
  await saveSample('financePriorPeriodArchive', initialArchivePath, '财务比较期三表与同比-v1.zip');

  const originalPriorSha = first.sources.find((source) => source.id === 'PRIOR-INCOME')?.provenance?.sha256;
  const sourceRevisionPath = path.join(documentsDir, FINANCE_FILES.sourceRevision);
  await updateFinanceWorkbook(documentsDir, FINANCE_FILES.sourceRevision, async (workbook) => {
    replaceWorksheet(workbook, PRIOR_TOUR_SHEETS.income, [
      ['item', 'amount'], ...Object.entries({ ...PRIOR_TOUR_ITEM_VALUES, 'operating-revenue': '1100.00' }),
    ]);
  });
  const revisedSha = sha256(await fs.readFile(sourceRevisionPath));
  const revisedActivity = structuredClone(fixture.priorPeriodActivity);
  revisedActivity.incomeItems[0].amount = '1100.00';
  const correctedSource = {
    ...fixture.sources.find((source) => source.id === 'PRIOR-INCOME'),
    path: sourceRevisionPath, name: FINANCE_FILES.sourceRevision,
  };
  const revisedTask = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'create-source-revision', viewIds: ['manual-revision', 'pending-resolution', 'accounting-close', 'source-revision'],
    input: {
      sources: [correctedSource],
      amountOverrides: [], mappingOverrides: [], manualAllocations: [], pendingActions: [], closeAdjustments: [],
      sourceRevisions: [{
        operation: 'replace', sourceId: 'PRIOR-INCOME', expectedPreviousSha256: originalPriorSha, newSha256: revisedSha,
        reason: 'TEST-ONLY 真实比较期原件更正', reviewer: 'UI-PRIOR-SOURCE-REVIEWER', reviewedAt: '2026-02-01T00:00:00Z',
      }],
      priorPeriodActivity: revisedActivity,
    },
    sourcePickerId: 'source-revision-path', sourceFileName: FINANCE_FILES.sourceRevision,
    resultViewLabel: '期末结账与报表底稿', expectedTexts: [],
    screenshotName: 'finance-cn-ui-prior-period-source-revised',
  });
  const revised = engineResult(revisedTask, 'source-revised');
  const revisedPriorCents = cents('1100.00') - cents('600.00') - cents('100.00');
  check('财务比较期真实原件替换后全量重算且旧指纹/归档不被改写', revised?.revision === 2
    && revisedPriorCents === 40_000n && cents('170.00') - revisedPriorCents === -23_000n
    && revised.accountingClose?.incomeStatementStatement?.lines.find((line) => line.item === 'net-profit')?.comparison
      ?.prior === '400.00'
    && revised.accountingClose?.incomeStatementStatement?.lines.find((line) => line.item === 'net-profit')?.comparison
      ?.delta === '-230.00'
    && revised.resultFingerprint !== first.resultFingerprint
    && revised.sources.find((source) => source.id === 'PRIOR-INCOME')?.provenance?.sha256 === revisedSha
    && sha256(await fs.readFile(initialArchivePath)) === initialArchiveHash, {
    previousSha256: originalPriorSha, revisedSha256: revisedSha,
  });
  const revisedDelivery = await reviewAndDeliver(revised, 'finance-cn-ui-prior-period-revised-sensitive');
  const revisedEntries = unzipSync(await fs.readFile(revisedDelivery.outputs?.published?.archive?.path));
  const revisedWorkbook = new ExcelJS.Workbook();
  await revisedWorkbook.xlsx.load(revisedEntries['财务敏感结账底稿.xlsx']);
  const revisedNet = workbookRows(revisedWorkbook.getWorksheet('利润表底稿(多步式)')).find((row) => row.getCell(2).value === '净利润');
  check('财务比较期替换后真实 XLSX 为 400/-230/-57.5% 且初代归档不变', revisedDelivery.outputs?.published?.published === true
    && revisedNet?.getCell(4).value === '170.00' && revisedNet?.getCell(5).value === '400.00'
    && revisedNet?.getCell(6).value === '-230.00' && revisedNet?.getCell(7).value === '-57.500000%'
    && sha256(await fs.readFile(initialArchivePath)) === initialArchiveHash, {
    generationId: revisedDelivery.outputs?.published?.generationId,
  });
  await saveSample('financePriorPeriodRevisedArchive', revisedDelivery.outputs.published.archive.path, '财务比较期原件替换-v2.zip');
  return { initialArchivePath, initialArchiveHash, revisedArchivePath: revisedDelivery.outputs.published.archive.path };
}

async function runSixSourceCloseTour(context, closePolicy) {
  const { documentsDir, check, release, sha256, evaluate, saveSample } = context;
  const sources = closeFinanceSources(documentsDir);
  const sourcePaths = sources.map((source) => source.path);
  const sourceHashes = new Map(await Promise.all(sourcePaths.map(async (sourcePath) => [sourcePath, sha256(await fs.readFile(sourcePath))])));
  const input = { title: '财务六来源期末结账真实界面巡游', period: JANUARY, sources, closePolicy };
  const calculated = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'run-reconciliation',
    viewIds: ['source-configuration', 'accounting-close'], emptyFormCheck: false, formCheck: true,
    preflightActionId: 'finance-preflight-action', preflightNoCheckpoint: true,
    preflightExpectedTexts: ['受理预检聚合摘要', '静态问题代码计数', '已读取安全来源概况'],
    preflightForbiddenTexts: ['客户甲', '供应商乙', 'INV-002', 'AP-002', 'V1', 'POSTED', '300.00', 'resultFingerprint'],
    input, sourcePickerId: 'source-files', sourceFileName: FINANCE_FILES.vouchers,
    resultViewLabel: '期末结账与报表底稿',
    expectedTexts: ['1520.00', '10.00', '170.00', '1390.00', '销售收款'],
    screenshotName: 'finance-cn-ui-six-source-close-run',
  });
  await assertPreflightContract(evaluate, check, {
    sources: 6, records: 28, accounts: 6, openingBalances: 6, voucherLines: 10,
    forbidden: ['客户甲', '供应商乙', 'INV-002', 'AP-002', 'V1', 'POSTED', '300.00', documentsDir, ...sourcePaths, 'resultFingerprint'],
  });
  const first = engineResult(calculated, 'reconciled');
  const close = first?.accountingClose;
  const previewed = calculated.result?.outputs?.previewed?.sources;
  const runMetadata = professionalTaskMetadata(calculated);
  check('财务六来源均来自启动前授权的真实 XLSX 且冻结快照/预览完整', runMetadata?.actionId === 'run-reconciliation'
    && runMetadata.executionId === 'finance-run' && first?.sources?.length === 6
    && first.sources.every((source) => sourcePaths.includes(source.path) && source.provenance?.sha256 === sourceHashes.get(source.path))
    && previewed?.length === 6 && previewed.map((source) => source.table?.totalRows).join(',') === '3,3,3,7,7,11'
    && first.sources.map((source) => source.recordCount).join(',') === '2,2,2,6,6,10', {
    sources: first?.sources?.map((source) => ({ kind: source.kind, records: source.recordCount })),
    previewRows: previewed?.map((source) => source.table?.totalRows),
  });
  const independent = independentlyRecalculatedClose(close, previewed ?? [], closePolicy);
  check('财务六来源用 BigInt 分独立复算试算/账龄/现金桥接/资产负债表/利润表', independent.ok
    && independent.closingDebit === '1520.00' && independent.closingCredit === '1520.00'
    && independent.ledgerNetChange === '10.00' && independent.cashFlowNet === '10.00'
    && independent.profit === '170.00' && independent.assets === '1390.00' && independent.liabilitiesAndEquity === '1390.00'
    && close?.conserved === true && close.exceptions?.length === 0
    && close.externalPosting === false && close.ledgerWriteback === false, independent);

  const reviewedTask = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'submit-review', viewIds: ['human-review'],
    input: { decisions: reviewDrafts(first, CLOSE_REVIEW_REASON, CLOSE_REVIEWER) },
    resultViewLabel: '期末结账与报表底稿', expectedTexts: ['1520.00'],
    screenshotName: 'finance-cn-ui-six-source-reviewed',
  });
  const reviewed = engineResult(reviewedTask, 'reviewed');
  const reviewMetadata = professionalTaskMetadata(reviewedTask);
  check('财务六来源当前异常经 TEST-ONLY 人工复核后取得最新 final 指纹', reviewMetadata?.actionId === 'submit-review'
    && reviewMetadata.executionId === 'finance-review' && currentReviewMatches(reviewed, 1, CLOSE_REVIEWER)
    && /^[a-f0-9]{64}$/.test(reviewed?.resultFingerprint ?? ''), { fingerprint: reviewed?.resultFingerprint });

  const ruleResourceBasis = financeRuleBasis(release);
  const testOrdinaryNames = ['TEST-ONLY-财务脱敏摘要.docx', 'TEST-ONLY-财务脱敏摘要.pdf', '财务脱敏摘要.xlsx', 'run.json', 'manifest.json'];
  const testSensitiveNames = ['TEST-ONLY-财务敏感结账底稿.docx', 'TEST-ONLY-财务敏感结账底稿.pdf', '财务敏感结账底稿.xlsx', 'run.json', 'manifest.json'];
  const finalInput = {
    expectedFingerprint: reviewed.resultFingerprint, ruleResourceBasis,
    delivery: { mode: 'draft', scope: 'redacted-summary' },
  };
  const ordinaryTask = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'deliver-results', viewIds: ['reconciliation-results'],
    input: finalInput, resultViewLabel: '历史成果',
    expectedTexts: ['已交付文件', ...testOrdinaryNames.slice(0, 3), 'run.json', 'manifest.json'],
    screenshotName: 'finance-cn-ui-six-source-redacted-final',
  });
  const ordinaryOutputs = ordinaryTask.result?.outputs;
  const ordinaryPlan = ordinaryOutputs?.prepared?.delivery;
  const ordinaryPublished = ordinaryOutputs?.published;
  const ordinaryGeneration = ordinaryPlan?.generationId;
  const ordinaryMetadata = professionalTaskMetadata(ordinaryTask);
  check('财务普通 TEST-ONLY 草稿使用真实 action/execution、最新指纹和 release descriptor SHA', ordinaryMetadata?.actionId === 'deliver-results'
    && ordinaryMetadata.executionId === 'finance-deliver' && ordinaryPlan?.mode === 'draft' && ordinaryPlan?.testDraft === true
    && ordinaryPlan.scope === 'redacted-summary' && ordinaryPlan.resultFingerprint === reviewed.resultFingerprint
    && canonical(ordinaryPlan.archive?.manifest?.content?.ruleBasis) === canonical(ruleResourceBasis)
    && ordinaryPublished?.published === true && ordinaryPublished.mode === 'draft' && ordinaryPublished.testDraft === true
    && ordinaryPublished.generationId === ordinaryGeneration
    && ordinaryPublished.externalSubmission === false, {
    generationId: ordinaryGeneration, ruleResourceBasis,
    actual: {
      metadata: ordinaryMetadata,
      plan: {
        mode: ordinaryPlan?.mode, scope: ordinaryPlan?.scope, resultFingerprint: ordinaryPlan?.resultFingerprint,
        ruleBasis: ordinaryPlan?.archive?.manifest?.content?.ruleBasis,
      },
      published: {
        published: ordinaryPublished?.published, mode: ordinaryPublished?.mode,
        generationId: ordinaryPublished?.generationId, externalSubmission: ordinaryPublished?.externalSubmission,
      },
      reviewedFingerprint: reviewed.resultFingerprint,
    },
  });
  const ordinaryArchivePath = ordinaryPublished?.archive?.path;
  if (!ordinaryArchivePath) throw new Error('六来源普通 final 没有真实 ZIP');
  const ordinaryArchiveBytes = await fs.readFile(ordinaryArchivePath);
  const ordinaryArchiveHash = sha256(ordinaryArchiveBytes);
  const ordinaryEntries = unzipSync(ordinaryArchiveBytes);
  const ordinaryRunText = decoder.decode(ordinaryEntries['run.json']);
  const ordinaryManifestText = decoder.decode(ordinaryEntries['manifest.json']);
  const ordinaryRun = JSON.parse(ordinaryRunText);
  const ordinaryManifest = JSON.parse(ordinaryManifestText);
  const ordinaryForbidden = ['客户甲', '供应商乙', 'INV-002', 'AP-002', 'V1', 'POSTED', documentsDir,
    ...sourcePaths, CLOSE_REVIEWER, CLOSE_REVIEW_REASON, '300.00', 'sourceRows', 'postedEvidence'];
  const ordinaryArtifactsMatch = testOrdinaryNames.every((name) => {
    const artifact = ordinaryPublished.artifacts?.find((entry) => entry.name === name);
    return ordinaryEntries[name]?.length > 0 && artifact?.sha256 === sha256(ordinaryEntries[name]) && artifact.size === ordinaryEntries[name].length;
  });
  check('财务普通 TEST-ONLY DOCX/PDF/XLSX/run/manifest 真实且公开投影彻底脱敏', ordinaryArtifactsMatch
    && Buffer.from(ordinaryEntries['TEST-ONLY-财务脱敏摘要.pdf'].subarray(0, 4)).toString() === '%PDF'
    && ordinaryRun?.schemaVersion === 1 && ordinaryRun.scope === 'redacted-summary'
    && ordinaryRun.result?.resultFingerprint === reviewed.resultFingerprint && ordinaryRun.result?.counts?.accounts === 6
    && ordinaryRun.result?.counts?.voucherLines === 10 && ordinaryRun.result?.conservation?.accountingClose === true
    && ordinaryManifest?.generationId === ordinaryGeneration && ordinaryManifest.mode === 'draft' && ordinaryManifest.testDraft === true
    && ordinaryManifest.scope === 'redacted-summary' && ordinaryManifest.resultFingerprint === reviewed.resultFingerprint
    && canonical(ordinaryManifest.ruleBasis) === canonical(ruleResourceBasis)
    && ordinaryManifest.sources?.length === 6
    && ordinaryManifest.sources.every((source) => Object.keys(source).sort().join(',') === 'id,kind,recordCount')
    && ordinaryForbidden.every((text) => !ordinaryRunText.includes(text) && !ordinaryManifestText.includes(text)), {
    entries: Object.keys(ordinaryEntries), counts: ordinaryRun?.result?.counts,
  });
  const ordinaryWorkbook = new ExcelJS.Workbook();
  await ordinaryWorkbook.xlsx.load(ordinaryEntries['财务脱敏摘要.xlsx']);
  const ordinarySummaryRows = workbookRows(ordinaryWorkbook.getWorksheet('脱敏摘要'));
  check('财务普通 final XLSX 只有聚合摘要且无敏感明细表', ordinaryWorkbook.worksheets.map((sheet) => sheet.name).join(',')
      === '脱敏摘要,匿名问题聚合,安全来源概况'
    && workbookRows(ordinaryWorkbook.getWorksheet('安全来源概况')).length === 6
    && ordinarySummaryRows.some((row) => row.getCell(1).value === '期末结账守恒' && stringCell(row.getCell(2), '通过'))
    && ordinarySummaryRows.some((row) => row.getCell(1).value === 'final复核门' && stringCell(row.getCell(2), '通过')),
  ordinaryWorkbook.worksheets.map((sheet) => sheet.name));

  const sensitiveTask = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'deliver-sensitive-results', viewIds: ['sensitive-delivery'],
    input: {
      expectedFingerprint: reviewed.resultFingerprint, ruleResourceBasis,
      delivery: {
        mode: 'draft', scope: 'sensitive-detail',
        sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
      },
    },
    resultViewLabel: '独立敏感底稿交付', expectedTexts: testSensitiveNames.slice(0, 3),
    screenshotName: 'finance-cn-ui-six-source-sensitive-final',
  });
  const sensitiveOutputs = sensitiveTask.result?.outputs;
  const sensitivePlan = sensitiveOutputs?.prepared?.delivery;
  const sensitivePublished = sensitiveOutputs?.published;
  const sensitiveGeneration = sensitivePlan?.generationId;
  const sensitiveMetadata = professionalTaskMetadata(sensitiveTask);
  check('财务敏感 TEST-ONLY 独立 action/execution、双授权和 generation 均真实生效', sensitiveMetadata?.actionId === 'deliver-sensitive-results'
    && sensitiveMetadata.executionId === 'finance-deliver-sensitive' && sensitivePlan?.mode === 'draft' && sensitivePlan?.testDraft === true
    && sensitivePlan.scope === 'sensitive-detail' && sensitivePlan.resultFingerprint === reviewed.resultFingerprint
    && sensitiveMetadata.input?.delivery?.sensitiveAuthorization?.detailGranted === true
    && sensitiveMetadata.input?.delivery?.sensitiveAuthorization?.scopeGranted === true
    && sensitivePublished?.published === true
    && sensitivePublished.generationId === sensitiveGeneration && sensitiveGeneration !== ordinaryGeneration
    && sensitivePublished.directory !== ordinaryPublished.directory
    && sensitiveOutputs.recorded?.result?.publications?.map((item) => item.generationId).join(',')
      === `${ordinaryGeneration},${sensitiveGeneration}`, { ordinaryGeneration, sensitiveGeneration });
  const sensitiveArchivePath = sensitivePublished?.archive?.path;
  if (!sensitiveArchivePath) throw new Error('六来源敏感 TEST-ONLY 没有真实 ZIP');
  const sensitiveEntries = unzipSync(await fs.readFile(sensitiveArchivePath));
  const sensitiveRunText = decoder.decode(sensitiveEntries['run.json']);
  const sensitiveDocx = decoder.decode(unzipSync(sensitiveEntries['TEST-ONLY-财务敏感结账底稿.docx'])['word/document.xml']);
  const sensitiveWorkbook = new ExcelJS.Workbook();
  await sensitiveWorkbook.xlsx.load(sensitiveEntries['财务敏感结账底稿.xlsx']);
  const sensitiveSheetNames = sensitiveWorkbook.worksheets.map((sheet) => sheet.name);
  check('财务敏感 TEST-ONLY 含真实完整底稿且普通 generation/归档字节保持不变', testSensitiveNames.every((name) => sensitiveEntries[name]?.length > 0)
    && Buffer.from(sensitiveEntries['TEST-ONLY-财务敏感结账底稿.pdf'].subarray(0, 4)).toString() === '%PDF'
    && sensitiveRunText.includes('客户甲') && sensitiveRunText.includes('供应商乙')
    && sensitiveRunText.includes('INV-002') && sensitiveRunText.includes('AP-002')
    && sensitiveRunText.includes(CLOSE_REVIEWER) && sensitiveRunText.includes(CLOSE_REVIEW_REASON)
    && ['凭证平衡', '试算平衡', '往来辅助余额', '账龄汇总', '直接法现金流', '现金桥接', '资产负债表底稿', '利润表底稿', '复核状态']
      .every((name) => sensitiveSheetNames.includes(name))
    && workbookRows(sensitiveWorkbook.getWorksheet('试算平衡')).length === 6
    && workbookRows(sensitiveWorkbook.getWorksheet('凭证平衡')).length === 5
    && ['1520.00', '10.00', '170.00', '1390.00', '期末结账工作底稿'].every((text) => sensitiveDocx.includes(text))
    && sensitiveArchivePath !== ordinaryArchivePath && sha256(await fs.readFile(ordinaryArchivePath)) === ordinaryArchiveHash,
  { ordinaryArchiveHash, sensitiveSheets: sensitiveSheetNames });

  const driftPolicy = structuredClone(closePolicy);
  driftPolicy.cashFlowItems[0].label = 'DRIFT-SAME-ID-CASH-LABEL';
  const driftInput = { ...input, title: '财务同 ID 语义漂移真实 UI 拒绝巡游', closePolicy: driftPolicy };
  const driftCalculated = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'run-reconciliation',
    viewIds: ['source-configuration', 'accounting-close'], input: driftInput,
    sourcePickerId: 'source-files', sourceFileName: FINANCE_FILES.vouchers,
    resultViewLabel: '期末结账与报表底稿', expectedTexts: ['1520.00', 'DRIFT-SAME-ID-CASH-LABEL'],
    screenshotName: 'finance-cn-ui-semantic-drift-run',
  });
  const driftFirst = engineResult(driftCalculated, 'reconciled');
  const driftPreview = driftCalculated.result?.outputs?.previewed?.sources;
  const driftIndependent = independentlyRecalculatedClose(driftFirst?.accountingClose, driftPreview ?? [], driftPolicy);
  check('财务同 ID 现金流标签漂移仍守恒且独立复算数值不变', driftIndependent.ok
    && driftIndependent.closingDebit === '1520.00' && driftIndependent.ledgerNetChange === '10.00'
    && driftIndependent.profit === '170.00' && driftIndependent.assets === '1390.00'
    && driftFirst?.accountingClose?.cashFlows?.find((item) => item.code === 'CF-RECEIPT')?.label === 'DRIFT-SAME-ID-CASH-LABEL',
  driftIndependent);
  const driftReviewedTask = await runWorkspaceObjectSmoke({
    ...context, packId: 'finance-cn', actionId: 'submit-review', viewIds: ['human-review'],
    input: { decisions: reviewDrafts(driftFirst, CLOSE_REVIEW_REASON, CLOSE_REVIEWER) },
    resultViewLabel: '期末结账与报表底稿', expectedTexts: ['1520.00'],
    screenshotName: 'finance-cn-ui-semantic-drift-reviewed',
  });
  const driftReviewed = engineResult(driftReviewedTask, 'reviewed');
  const beforeFinalIds = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.map(t=>t.id))`);
  let driftFailure;
  try {
    await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'deliver-results', viewIds: ['reconciliation-results'],
      input: {
        expectedFingerprint: driftReviewed.resultFingerprint, ruleResourceBasis,
        delivery: { mode: 'final', scope: 'redacted-summary' },
      },
      resultViewLabel: '历史成果', expectedTexts: ['不应发布'], screenshotName: 'finance-cn-ui-semantic-drift-final',
    });
  } catch (error) {
    driftFailure = error;
  }
  const failedTasks = await evaluate(`window.electron.runtimeGetState().then(s=>s.tasks.filter(t=>!${JSON.stringify(beforeFinalIds)}.includes(t.id)))`);
  const driftTask = failedTasks.find((task) => professionalTaskMetadata(task)?.actionId === 'deliver-results');
  const driftMetadata = professionalTaskMetadata(driftTask);
  const driftGeneration = driftMetadata?.input?.delivery?.generationId;
  const publishedRoot = path.dirname(path.dirname(ordinaryArchivePath));
  const noDriftGeneration = typeof driftGeneration === 'string' && driftGeneration.length > 0
    && await pathMissing(path.join(publishedRoot, driftGeneration));
  check('财务结构测试资源 final 必失败且不创建 published/<generation>', /完整计算语义不一致|职业包步骤执行失败|生产执行/.test(String(driftFailure ?? ''))
    && driftTask?.status === 'failed' && driftMetadata?.executionId === 'finance-deliver'
    && driftMetadata.input?.expectedFingerprint === driftReviewed.resultFingerprint
    && canonical(driftMetadata.input?.ruleResourceBasis) === canonical(ruleResourceBasis)
    && !driftTask.result?.outputs?.prepared && !driftTask.result?.outputs?.published && !driftTask.result?.outputs?.archive
    && noDriftGeneration && sha256(await fs.readFile(ordinaryArchivePath)) === ordinaryArchiveHash, {
    status: driftTask?.status, error: String(driftFailure ?? ''), driftGeneration, publishedRoot,
  });
  await saveSample('financeFinalArchive', ordinaryArchivePath, 'TEST-ONLY-财务脱敏期末结账-v1.zip');
  await saveSample('financeSensitiveArchive', sensitiveArchivePath, 'TEST-ONLY-财务敏感结账底稿-v1.zip');
  const sensitiveArchiveHash = sha256(await fs.readFile(sensitiveArchivePath));
  const fixedAssets = await runFixedAssetCloseTour(context, closePolicy);
  check('财务固定资产真实巡游不改变既有普通/敏感 final 归档字节', sha256(await fs.readFile(ordinaryArchivePath)) === ordinaryArchiveHash
    && sha256(await fs.readFile(sensitiveArchivePath)) === sensitiveArchiveHash, {
    fixedSensitiveArchive: fixedAssets.sensitiveArchivePath,
  });
  return { ordinaryArchivePath, ordinaryArchiveHash, sensitiveArchivePath, fixedAssets };
}

export const financeCnTourScenario = {
  packId: 'finance-cn',
  selectionCheck: '财务可在对话中独立选择',
  prepareUiSources: prepareFinanceUiSources,
  updatePlan: {
    permissionExpansion: {
      id: 'runtime.tasks',
      apiVersion: '1.0.0',
      permission: 'tools.invoke',
      hosts: ['myagent:professional-pack-host'],
    },
  },
  async uiSmoke(context) {
    const { documentsDir, check, release, updateReleases, saveSample, sha256, evaluate, active } = context;
    const structuralRule = JSON.parse(await fs.readFile(new URL('../professional-packages/finance-cn/rules/structural-close-policy.json', import.meta.url), 'utf8'));
    if (structuralRule.ruleSetId !== FINANCE_RULESET_ID || !structuralRule.closePolicy) throw new Error('财务巡游必须复用当前包内结构规则资源');
    const closePolicy = structuralRule.closePolicy;
    if (process.env.MYAGENT_FINANCE_TOUR_TAXONOMY_ONLY === '1') {
      await runTaxonomyUnverifiedMonthEndTour(context, closePolicy);
      return;
    }
    await runFinancialWorkbenchTour(context);
    const initialInput = {
      title: '财务三来源与未决处置真实界面巡游', period: JANUARY, sources: financeSources(documentsDir),
    };
    const actualSourcePaths = financeSources(documentsDir).map((source) => source.path);
    const calculated = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'run-reconciliation', viewIds: ['source-configuration'],
      emptyFormCheck: true, formCheck: true, discoveryCheck: true,
      preflightActionId: 'finance-preflight-action', preflightNoCheckpoint: true,
      preflightExpectedTexts: ['受理预检聚合摘要', '静态问题代码计数', '已读取安全来源概况'],
      preflightForbiddenTexts: ['NO-1', 'NO-2', '100.00', '60.00', '40.00', '20.00', '5.00', 'UI-EVID-WRITE-OFF-I2-5', 'resultFingerprint'],
      input: initialInput, sourcePickerId: 'source-files', sourceFileName: FINANCE_FILES.invoice,
      resultViewLabel: '对账结果',
      expectedTexts: ['2026-01', '120.00', '60.00', 'I1', 'I2', 'B2', 'pending'],
      screenshotName: 'finance-cn-ui-three-source-run',
    });
    const first = engineResult(calculated, 'reconciled');
    const firstReconciliation = first?.reconciliation;
    await assertPreflightContract(evaluate, check, {
      sources: 3, records: 5, accounts: 0, openingBalances: 0, voucherLines: 0,
      forbidden: ['NO-1', 'NO-2', '100.00', '60.00', '40.00', '20.00', '5.00', 'UI-EVID-WRITE-OFF-I2-5', documentsDir, ...actualSourcePaths, 'resultFingerprint'],
    });
    const sourceHashes = new Map(await Promise.all(actualSourcePaths.map(async (sourcePath) => [sourcePath, sha256(await fs.readFile(sourcePath))])));
    const sourced = calculated.result?.outputs?.sourced?.sources;
    const previewed = calculated.result?.outputs?.previewed?.sources;
    const configuredInput = professionalTaskInput(calculated);
    const configuredSourcesValid = configuredInput?.requestId === first?.requestId && configuredInput.revision === 1
      && configuredInput.sources?.length === 3
      && configuredInput.sources.every((source) => actualSourcePaths.includes(source.path)
        && source.name !== 'professional-ui-source.xlsx');
    const sourceAuditValid = configuredSourcesValid && first?.sources?.length === 3 && first.sources.every((source) =>
      actualSourcePaths.includes(source.path) && source.provenance?.sha256 === sourceHashes.get(source.path)
      && source.name !== 'professional-ui-source.xlsx')
      && sourced?.length === 3 && sourced.every((source) => actualSourcePaths.includes(source.path))
      && previewed?.length === 3 && previewed.map((source) => source.table?.totalRows).join(',') === '3,3,2';
    check('财务一次多选授权后仅三份真实财务 XLSX 进入来源快照与预览', calculated.origin?.version === release.manifest.version
      && first?.revision === 1 && sourceAuditValid, {
      sources: first?.sources?.map((source) => ({ id: source.id, name: source.name, records: source.recordCount })),
      previewRows: previewed?.map((source) => source.table?.totalRows),
    });
    check('财务首 run 真实形成 I1/B1=60 部分匹配及双侧余额', firstReconciliation?.summary?.invoiceTotal === '120.00'
      && firstReconciliation.summary.bankTransactionTotal === '100.00'
      && firstReconciliation.summary.matchedAmount === '60.00'
      && firstReconciliation.summary.partialInvoiceAmount === '40.00'
      && firstReconciliation.summary.unmatchedInvoiceAmount === '20.00'
      && firstReconciliation.summary.unmatchedBankTransactionAmount === '40.00'
      && firstReconciliation.summary.ledgerEntryCount === 1
      && firstReconciliation.allocations?.length === 1 && allocation(first, 'I1', 'B1')?.amount === '60.00'
      && balance(first, 'invoice', 'I1')?.remainingAmount === '40.00'
      && balance(first, 'invoice', 'I2')?.remainingAmount === '20.00'
      && balance(first, 'bank', 'B2')?.remainingAmount === '40.00'
      && firstReconciliation.ledgerAttachments?.[0]?.ledgerEntryId === 'L1'
      && independentlyConserved(firstReconciliation), firstReconciliation?.summary);
    const firstClosing = firstReconciliation?.closingItems ?? [];
    check('财务首 run 期末保留 I1=40、I2=20、B2=40 且期间守恒', firstClosing.length === 3
      && firstClosing.some((item) => item.recordId === 'I1' && item.status === 'partial' && item.amount === '40.00')
      && firstClosing.some((item) => item.recordId === 'I2' && item.status === 'unmatched' && item.amount === '20.00')
      && firstClosing.some((item) => item.recordId === 'B2' && item.amount === '40.00')
      && firstReconciliation.periodConservation?.invoice?.closingAmount === '60.00'
      && firstReconciliation.periodConservation?.bank?.closingAmount === '40.00', firstClosing);
    check('财务首 run 当前异常均待人工复核且最终交付尚未就绪', first?.issues?.length === 3
      && ['partial-match', 'unmatched-bank-transaction', 'unmatched-invoice'].every((code) =>
        first.issues.some((issue) => issue.code === code && issue.revision === 1 && issue.status === 'pending'))
      && first.issues.every((issue) => issue.resolution === 'review')
      && first.reviewSummary?.readyForFinalDelivery === false && first.publications?.length === 0, first.issues);

    const reviewed = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'submit-review', viewIds: ['human-review'],
      input: { decisions: reviewDrafts(first, '已核对首版当前异常、来源单元格和剩余额度') },
      resultViewLabel: '对账结果', expectedTexts: ['reviewed', '120.00', '60.00'],
      screenshotName: 'finance-cn-ui-revision-one-reviewed',
    });
    const reviewedFirst = engineResult(reviewed, 'reviewed');
    const reviewedInput = professionalTaskInput(reviewed);
    const hostDecisionsValid = reviewedInput?.requestId === first.requestId && reviewedInput.revision === 1
      && reviewedInput.decisions?.length === first.issues.length && reviewedInput.decisions.every((decision) =>
        first.issues.some((issue) => issue.id === decision.issueId && issue.fingerprint === decision.fingerprint)
        && decision.issueRevision === 1 && Number.isSafeInteger(decision.decidedAt));
    check('财务首版当前复核由宿主派生指纹/时间并逐 issue 记录', hostDecisionsValid && currentReviewMatches(reviewedFirst, 1)
      && reviewedFirst.reviewDecisions?.length === first.issues.length
      && reviewedFirst.reviewDecisions.every((decision) => decision.revision === 1), reviewedFirst?.reviewSummary);

    const revised = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'create-revision', viewIds: ['manual-revision'],
      input: {
        manualAllocations: [{
          groupId: 'use-invoice-remainder', invoiceId: 'I1', bankTransactionId: 'B2', amount: '40.00',
          reason: '使用 I1 剩余 40.00 额度核对 B2 尾款',
        }],
        amountOverrides: [], mappingOverrides: [],
      },
      resultViewLabel: '对账结果', expectedTexts: ['100.00', '40.00', '20.00', 'I1', 'B2', 'pending'],
      screenshotName: 'finance-cn-ui-remainder-revised',
    });
    const revisedResult = engineResult(revised, 'revised');
    const revisedReconciliation = revisedResult?.reconciliation;
    check('财务新 revision 使用 I1 剩余额度完成 I1/B2=40 人工分摊', revisedResult?.revision === 2
      && revisedResult.parentRequestId === first.requestId && revisedResult.lineageId === first.lineageId
      && revisedResult.manualAllocations?.length === 1
      && revisedResult.manualAllocations[0]?.revision === 2
      && allocation(revisedResult, 'I1', 'B1')?.amount === '60.00'
      && allocation(revisedResult, 'I1', 'B2')?.amount === '40.00'
      && revisedReconciliation?.allocations?.length === 2
      && revisedReconciliation.summary?.matchedAmount === '100.00'
      && balance(revisedResult, 'invoice', 'I1')?.availableAmount === '100.00'
      && balance(revisedResult, 'invoice', 'I1')?.allocatedAmount === '100.00'
      && balance(revisedResult, 'invoice', 'I1')?.remainingAmount === '0.00'
      && balance(revisedResult, 'bank', 'B2')?.allocatedAmount === '40.00'
      && balance(revisedResult, 'bank', 'B2')?.remainingAmount === '0.00'
      && independentlyConserved(revisedReconciliation), revisedReconciliation?.summary);
    check('财务修订后期末只剩 I2=20，旧决定不冒充新 revision 复核', revisedReconciliation?.closingItems?.length === 1
      && revisedReconciliation.closingItems[0]?.recordId === 'I2'
      && revisedReconciliation.closingItems[0]?.amount === '20.00'
      && revisedReconciliation.periodConservation?.invoice?.closingAmount === '20.00'
      && revisedReconciliation.periodConservation?.bank?.closingAmount === '0.00'
      && revisedResult.issues?.length === 2
      && revisedResult.issues.every((issue) => issue.revision === 2 && issue.status === 'pending')
      && revisedResult.reviewDecisions?.length === first.issues.length
      && revisedResult.reviewDecisions.every((decision) => decision.revision === 1)
      && revisedResult.reviewSummary?.readyForFinalDelivery === false, revisedResult?.reviewSummary);

    await selectFinanceTask(evaluate, revised.id);
    const reviewedAgain = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'submit-review', viewIds: ['human-review'],
      input: { decisions: reviewDrafts(revisedResult, '已核对新 revision 的当前异常与最终期末余额') },
      resultViewLabel: '对账结果', expectedTexts: ['reviewed', '100.00', '20.00'],
      screenshotName: 'finance-cn-ui-revision-two-reviewed',
    });
    const reviewedSecond = engineResult(reviewedAgain, 'reviewed');
    check('财务新 revision 再复核且两版不可变决定同时保留', currentReviewMatches(reviewedSecond, 2)
      && reviewedSecond.reviewDecisions?.length === first.issues.length + revisedResult.issues.length
      && reviewedSecond.reviewDecisions.some((decision) => decision.revision === 1)
      && reviewedSecond.reviewDecisions.some((decision) => decision.revision === 2), reviewedSecond?.reviewSummary);

    const pendingClosing = revisedReconciliation?.closingItems?.find((item) => item.recordId === 'I2');
    const pendingSource = { sourceId: 'invoice-source', sheet: '发票', cell: 'A3', address: '发票!A3', field: 'id' };
    const pending = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'create-pending-revision', viewIds: ['manual-revision', 'pending-resolution'],
      input: { manualAllocations: [], amountOverrides: [], mappingOverrides: [], pendingActions: [
        {
          id: 'UI-EVIDENCE-I2', closingItemId: pendingClosing?.id, kind: 'supplement-evidence', amount: '0.00', pendingReason: 'missing-evidence',
          ownerId: 'UI-FINANCE-OWNER', dueOn: '2026-02-05', actionOn: '2026-01-31', note: 'TEST-ONLY 补充已授权表格内的处置证据',
          reviewer: '财务处置复核员', reviewedAt: '2026-01-31T12:00:00Z', source: pendingSource,
        },
        {
          id: 'UI-WRITE-OFF-I2-5', closingItemId: pendingClosing?.id, kind: 'write-off', amount: '5.00', pendingReason: 'missing-payment',
          ownerId: 'UI-FINANCE-OWNER', dueOn: '2026-02-05', actionOn: '2026-01-31', note: 'TEST-ONLY 人工核销 5.00，不自动过账',
          reviewer: '财务处置复核员', reviewedAt: '2026-01-31T12:01:00Z', source: pendingSource,
          evidence: uiPendingEvidence(),
        },
      ] },
      resultViewLabel: '未决处置', expectedTexts: ['5.00', '15.00', 'partially-cleared', 'UI-WRITE-OFF-I2-5'],
      screenshotName: 'finance-cn-ui-pending-partial-clearing',
    });
    const pendingResult = engineResult(pending, 'revised');
    check('财务真实 UI 补证并部分核销后只剩余 I2=15', pendingResult?.revision === 3
      && pendingResult.pendingActions?.length === 2 && pendingResult.pendingActions.every((action) => action.revision === 3)
      && pendingResult.pendingActions.find((action) => action.id === 'UI-WRITE-OFF-I2-5')?.evidence?.evidenceId === 'UI-EVID-WRITE-OFF-I2-5'
      && pendingResult.pendingActions.find((action) => action.id === 'UI-WRITE-OFF-I2-5')?.evidence?.fieldSources?.amount?.address === '发票!H3'
      && pendingResult.pendingActions.find((action) => action.id === 'UI-WRITE-OFF-I2-5')?.evidence?.verified === true
      && pendingResult.reconciliation?.pendingResolution?.clearedAmount === '5.00'
      && pendingResult.reconciliation?.pendingResolution?.remainingAmount === '15.00'
      && pendingResult.reconciliation?.pendingResolution?.states?.[0]?.ageDays === 20
      && pendingResult.reconciliation?.closingItems?.length === 1
      && pendingResult.reconciliation.closingItems[0]?.recordId === 'I2'
      && pendingResult.reconciliation.closingItems[0]?.amount === '15.00'
      && pendingResult.reconciliation.closingItems[0]?.resolvedAmount === '5.00'
      && pendingResult.reconciliation.periodConservation?.invoice?.resolvedAmount === '5.00'
      && pendingResult.reconciliation.periodConservation?.invoice?.closingAmount === '15.00'
      && pendingResult.reconciliation.pendingResolution?.externalPosting === false
      && pendingResult.reconciliation.pendingResolution?.bankExecution === false
      && independentlyConserved(pendingResult.reconciliation), pendingResult.reconciliation?.pendingResolution);

    const reviewedThirdTask = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'submit-review', viewIds: ['human-review'],
      input: { decisions: reviewDrafts(pendingResult, '已核对未决补证、部分核销来源、剩余余额和当前异常') },
      resultViewLabel: '对账结果', expectedTexts: ['reviewed', '15.00', '5.00'],
      screenshotName: 'finance-cn-ui-pending-revision-reviewed',
    });
    const reviewedThird = engineResult(reviewedThirdTask, 'reviewed');
    check('财务处置 revision 重新复核且最终交付不冒充自动过账', currentReviewMatches(reviewedThird, 3)
      && reviewedThird.reviewDecisions?.length === first.issues.length + revisedResult.issues.length + pendingResult.issues.length
      && reviewedThird.reviewDecisions.some((decision) => decision.revision === 3)
      && reviewedThird.reconciliation?.pendingResolution?.remainingAmount === '15.00', reviewedThird?.reviewSummary);

    const delivered = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'deliver-results', viewIds: ['reconciliation-results'],
      input: { delivery: { mode: 'draft', scope: 'redacted-summary' } }, resultViewLabel: '历史成果',
      expectedTexts: ['已交付文件', '财务脱敏摘要.docx', '财务脱敏摘要.pdf', '财务脱敏摘要.xlsx', 'run.json', 'manifest.json'],
      screenshotName: 'finance-cn-ui-draft-published',
    });
    const outputs = delivered.result?.outputs;
    const plan = outputs?.prepared?.delivery;
    const published = outputs?.published;
    const recordedResult = outputs?.recorded?.result;
    const generationId = plan?.generationId;
    check('财务 draft 计划、真实发布回执与 record-publication 使用同一宿主 generation', plan?.mode === 'draft'
      && plan.scope === 'redacted-summary' && plan.revision === 3 && plan.review?.readyForFinalDelivery === true
      && typeof generationId === 'string' && generationId.length > 0
      && published?.published === true && published.externalSubmission === false
      && published.mode === 'draft' && published.classification?.mode === 'draft'
      && published.generationId === generationId && recordedResult?.revision === 3
      && recordedResult.reviewSummary?.readyForFinalDelivery === true, { generationId, published: published?.published });
    const archivePath = published?.archive?.path;
    if (!archivePath) throw new Error('财务 draft 没有真实 ZIP 路径');
    const archiveBytes = await fs.readFile(archivePath);
    const archiveHash = sha256(archiveBytes);
    const entries = unzipSync(archiveBytes);
    const required = [...ORDINARY_NAMES];
    check('财务 draft 交付包含真实脱敏 DOCX/PDF/XLSX/run.json/manifest/ZIP', archiveBytes.subarray(0, 2).toString() === 'PK'
      && required.every((name) => entries[name]?.length > 0)
      && Buffer.from(entries['财务脱敏摘要.pdf'].subarray(0, 4)).toString() === '%PDF', Object.keys(entries));

    const docxXml = decoder.decode(unzipSync(entries['财务脱敏摘要.docx'])['word/document.xml']);
    const requiredDocxTexts = ['草稿', '财务对账与期末结账脱敏摘要', '脱敏聚合信息', '当前 revision：3',
      '发票期间守恒：通过', '银行期间守恒：通过', '期末结账守恒：未启用'];
    const ordinaryDraftForbidden = ['120.00', '100.00', '60.00', '40.00', '20.00', '15.00', '5.00',
      'UI-WRITE-OFF-I2-5', 'UI-EVID-WRITE-OFF-I2-5', 'UI-REF-WRITE-OFF-I2-5', 'I1', 'I2', 'B1', 'B2', '甲', '乙', documentsDir, ...actualSourcePaths,
      '财务巡游复核员', '财务处置复核员', '已核对', 'TEST-ONLY 人工核销'];
    check('财务 DOCX 只含 draft 脱敏聚合信息且不含金额/身份/路径/复核自由文本', requiredDocxTexts.every((text) => docxXml.includes(text))
      && ordinaryDraftForbidden.every((text) => !docxXml.includes(text))
      && !docxXml.includes('[[') && !docxXml.includes('{{'), {
      docxBytes: entries['财务脱敏摘要.docx'].length, missing: requiredDocxTexts.filter((text) => !docxXml.includes(text)),
    });

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(entries['财务脱敏摘要.xlsx']);
    const summary = new Map();
    workbook.getWorksheet('脱敏摘要')?.eachRow((row, number) => {
      if (number > 1) summary.set(String(row.getCell(1).value), row.getCell(2));
    });
    const safeSourceRows = workbookRows(workbook.getWorksheet('安全来源概况'));
    check('财务 XLSX 重读仅含脱敏聚合/匿名问题/安全来源，不包含明细分摊或自由文本', workbook.worksheets.map((sheet) => sheet.name).join(',')
        === '脱敏摘要,匿名问题聚合,安全来源概况'
      && summary.get('当前revision')?.value === 3 && summary.get('来源数')?.value === 3
      && summary.get('问题数')?.value === pendingResult.issues.length && summary.get('待复核')?.value === 0
      && summary.get('已复核')?.value === pendingResult.issues.length && stringCell(summary.get('final复核门'), '通过')
      && stringCell(summary.get('发票期间守恒'), '通过') && stringCell(summary.get('银行期间守恒'), '通过')
      && stringCell(summary.get('期末结账守恒'), '未启用')
      && workbookRows(workbook.getWorksheet('匿名问题聚合')).length === pendingResult.issues.length
      && safeSourceRows.length === 3 && safeSourceRows.every((row) => row.cellCount === 3), {
      sheets: workbook.worksheets.map((sheet) => sheet.name), safeSources: safeSourceRows.length,
    });

    const runText = decoder.decode(entries['run.json']);
    const manifestText = decoder.decode(entries['manifest.json']);
    const runJson = JSON.parse(runText);
    const manifest = JSON.parse(manifestText);
    const publishedByName = new Map((published?.artifacts ?? []).map((artifact) => [artifact.name, artifact]));
    const publishedEntriesMatch = required.every((name) => {
      const artifact = publishedByName.get(name);
      return artifact?.sha256 === sha256(entries[name]) && artifact.size === entries[name].length;
    });
    const manifestHashesMatch = manifest.artifacts?.length === 4 && manifest.artifacts.every((artifact) =>
      entries[artifact.name] && artifact.sha256 === sha256(entries[artifact.name]) && artifact.size === entries[artifact.name].length);
    let publishedDiskFilesMatch = true;
    for (const name of required) {
      const artifact = publishedByName.get(name);
      if (!artifact?.path) publishedDiskFilesMatch = false;
      else {
        const bytes = await fs.readFile(artifact.path);
        publishedDiskFilesMatch = publishedDiskFilesMatch && sha256(bytes) === sha256(entries[name]) && bytes.length === entries[name].length;
      }
    }
    check('财务 run.json、manifest、逐文件及 ZIP SHA-256 与真实发布字节一致', runJson?.schemaVersion === 1
      && runJson.generationId === generationId && runJson.scope === 'redacted-summary' && runJson.result?.revision === 3
      && runJson.result?.reviewSummary?.readyForFinalDelivery === true
      && runJson.result?.counts?.invoices === 2 && runJson.result?.counts?.bankTransactions === 2
      && runJson.result?.counts?.ledgerEntries === 1 && runJson.result?.counts?.issues === pendingResult.issues.length
      && runJson.result?.conservation?.invoice === true && runJson.result?.conservation?.bank === true
      && runJson.result?.conservation?.accountingClose === undefined
      && runJson.result?.reconciliation === undefined && runJson.result?.reviewDecisions === undefined
      && runJson.result?.report === undefined && runJson.result?.accountingClose === undefined
      && manifest.generationId === generationId && manifest.revision === 3 && manifest.mode === 'draft'
      && manifest.scope === 'redacted-summary' && manifest.classification?.mode === 'draft' && manifest.testDraft === false
      && manifest.ruleBasis?.kind === 'rule-free-deterministic'
      && manifest.generatorVersion === `finance-cn-${release.manifest.version}` && manifest.review?.readyForFinalDelivery === true
      && manifest.sources?.length === 3
      && manifest.sources.every((source) => Object.keys(source).sort().join(',') === 'id,kind,recordCount')
      && ordinaryDraftForbidden.every((text) => !runText.includes(text) && !manifestText.includes(text))
      && publishedEntriesMatch && manifestHashesMatch && publishedDiskFilesMatch
      && published.archive.sha256 === archiveHash && outputs?.archive?.archive?.sha256 === archiveHash
      && publishedByName.get(path.basename(archivePath))?.sha256 === archiveHash, {
      archiveHash, manifestArtifacts: manifest.artifacts,
    });

    const publications = recordedResult?.publications;
    const publication = publications?.find((item) => item.generationId === generationId);
    let historicalFilesExist = Boolean(publication);
    for (const artifact of publication?.artifacts ?? []) {
      const publishedArtifact = publishedByName.get(artifact.name);
      const bytes = await fs.readFile(artifact.path);
      historicalFilesExist = historicalFilesExist && bytes.length > 0 && sha256(bytes) === artifact.sha256
        && publishedArtifact?.path === artifact.path && publishedArtifact.sha256 === artifact.sha256;
    }
    check('财务 record-publication 历史成果真实存在且绑定 draft generation/lineage/revision', publications?.length === 1
      && publication?.lineageId === first.lineageId && publication.revision === 3
      && publication.artifacts?.length === 6 && historicalFilesExist
      && required.concat(path.basename(archivePath)).every((name) => publication.artifacts.some((artifact) => artifact.name === name)), {
      generationId, artifacts: publication?.artifacts?.map((artifact) => ({ name: artifact.name, path: artifact.path })),
    });
    await saveSample('financeArchive', archivePath, '财务对账草稿交付-v3.zip');

    const redelivered = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'deliver-results', viewIds: ['reconciliation-results'],
      input: { delivery: { mode: 'draft', scope: 'redacted-summary' } }, resultViewLabel: '历史成果',
      expectedTexts: ['已交付文件', '财务脱敏摘要.docx', '财务脱敏摘要.pdf', '财务脱敏摘要.xlsx'], screenshotName: 'finance-cn-ui-second-generation-published',
    });
    const secondOutputs = redelivered.result?.outputs;
    const secondGeneration = secondOutputs?.prepared?.delivery?.generationId;
    check('财务再交付创建独立 generation 且旧成果哈希不变', secondOutputs?.published?.generationId === secondGeneration
      && secondOutputs?.prepared?.delivery?.scope === 'redacted-summary'
      && secondGeneration !== generationId && secondOutputs?.recorded?.result?.publications?.length === 2
      && secondOutputs.recorded.result.publications.map((item) => item.generationId).join(',') === `${generationId},${secondGeneration}`
      && sha256(await fs.readFile(archivePath)) === archiveHash
      && redelivered.origin?.releaseDigest === delivered.origin?.releaseDigest, {
      firstGeneration: generationId, secondGeneration,
      publications: secondOutputs.recorded.result.publications.map((item) => ({ generationId: item.generationId, revision: item.revision })),
    });
    await evaluate(`[...document.querySelectorAll('button')].find(item=>item.innerText.trim()==='语义比较 workbook|财务脱敏摘要.xlsx')?.click();true`);
    let semanticDiffVisible = false;
    for (let attempt = 0; attempt < 200; attempt += 1) {
      semanticDiffVisible = await evaluate(`Boolean(document.querySelector('[data-testid="semantic-diff-result-view"]'))`);
      if (semanticDiffVisible) break;
      await sleep(100);
    }
    check('财务两个真实 generation 可在工作区执行 XLSX 语义比较', semanticDiffVisible, { firstGeneration: generationId, secondGeneration });

    const sixSource = await runSixSourceCloseTour(context, structuredClone(closePolicy));
    check('财务六来源 final/敏感 final/语义漂移不改变旧三来源普通归档', sha256(await fs.readFile(archivePath)) === archiveHash
      && sha256(await fs.readFile(sixSource.ordinaryArchivePath)) === sixSource.ordinaryArchiveHash, {
      threeSourceArchiveHash: archiveHash, sixSourceArchiveHash: sixSource.ordinaryArchiveHash,
    });
    const priorPeriod = await runPriorPeriodComparisonTour(context, structuredClone(closePolicy));
    check('财务比较期两代交付不改变既有三来源与六来源归档', sha256(await fs.readFile(archivePath)) === archiveHash
      && sha256(await fs.readFile(sixSource.ordinaryArchivePath)) === sixSource.ordinaryArchiveHash
      && sha256(await fs.readFile(priorPeriod.initialArchivePath)) === priorPeriod.initialArchiveHash, {
      priorPeriodArchive: priorPeriod.initialArchivePath, revisedArchive: priorPeriod.revisedArchivePath,
    });

    const closing = recordedResult?.reconciliation?.closingItems?.[0];
    const openingRecord = recordedResult?.reconciliation?.invoices?.find((record) => record.id === closing?.recordId);
    const openingEvidence = {
      period: recordedResult.reconciliation.period, lineageId: recordedResult.lineageId,
      revision: recordedResult.revision, closingItems: recordedResult.reconciliation.closingItems,
      resultFingerprint: recordedResult.resultFingerprint,
    };
    const openingItems = [{
      kind: 'invoice', record: openingRecord, amount: closing?.amount,
      carriedFrom: {
        periodId: openingEvidence.period.id, lineageId: openingEvidence.lineageId,
        revision: openingEvidence.revision, closingItemId: closing?.id,
      },
    }];
    await selectFinanceTask(evaluate, calculated.id);
    const next = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'run-reconciliation',
      viewIds: ['source-configuration', 'opening-carryforward', 'accounting-close'],
      input: {
        title: '财务 2026-02 期初未决真实结转', period: FEBRUARY, closePolicy: '',
        sources: financeSources(documentsDir, true), openingEvidence, openingItems,
      },
      resultViewLabel: '对账结果', expectedTexts: ['2026-02', 'I2', '15.00', 'opening'],
      screenshotName: 'finance-cn-ui-february-opening',
    });
    const nextResult = engineResult(next, 'reconciled');
    const nextReconciliation = nextResult?.reconciliation;
    check('财务下期仅表头来源结转处置后 I2=15，carriedFrom 指向上期真实 closingItem', nextResult?.revision === 1
      && nextResult.sources?.length === 3 && nextResult.sources.every((source) => source.recordCount === 0)
      && nextReconciliation?.period?.id === '2026-02' && nextReconciliation.invoices?.length === 1
      && nextReconciliation.invoices[0]?.id === 'I2' && nextReconciliation.invoices[0]?.opening === true
      && nextReconciliation.invoices[0]?.amount === '15.00'
      && nextReconciliation.openingItems?.length === 1
      && nextReconciliation.openingItems[0]?.carriedFrom?.closingItemId === closing.id
      && nextReconciliation.openingItems[0]?.carriedFrom?.periodId === '2026-01'
      && nextReconciliation.openingItems[0]?.carriedFrom?.lineageId === first.lineageId
      && nextReconciliation.openingItems[0]?.carriedFrom?.revision === 3
      && balance(nextResult, 'invoice', 'I2')?.origin === 'opening'
      && balance(nextResult, 'invoice', 'I2')?.availableAmount === '15.00'
      && balance(nextResult, 'invoice', 'I2')?.remainingAmount === '15.00'
      && nextReconciliation.closingItems?.length === 1
      && nextReconciliation.closingItems[0]?.origin === 'opening'
      && nextReconciliation.closingItems[0]?.carriedFrom?.closingItemId === closing.id
      && nextReconciliation.periodConservation?.invoice?.openingAmount === '15.00'
      && nextReconciliation.periodConservation?.invoice?.currentAmount === '0.00'
      && nextReconciliation.periodConservation?.invoice?.closingAmount === '15.00'
      && independentlyConserved(nextReconciliation), {
      closingItemId: closing?.id, opening: nextReconciliation?.openingItems,
    });

    // 1.6.0 exclusive source revision is a separate branch from the original run,
    // so pending/manual overlays and all existing close/fixed-assets assertions stay unchanged.
    await selectFinanceTask(evaluate, calculated.id);
    const sourceRevisionPath = path.join(documentsDir, FINANCE_FILES.sourceRevision);
    const sourceRevisionSha = sha256(await fs.readFile(sourceRevisionPath));
    const ledgerTemplate = financeSources(documentsDir).find((source) => source.id === 'ledger-source');
    const sourceRevisionInput = {
      sources: [
        {
          ...ledgerTemplate, path: sourceRevisionPath, name: FINANCE_FILES.sourceRevision,
          sheet: '更正当期账簿', range: 'A1:E2',
        },
        {
          ...ledgerTemplate, id: 'ledger-extra', path: sourceRevisionPath, name: FINANCE_FILES.sourceRevision,
          sheet: '新增账簿', range: 'A1:E2',
        },
      ],
      sourceRevisions: [
        {
          operation: 'replace', sourceId: 'ledger-source', expectedPreviousSha256: sourceHashes.get(ledgerTemplate.path),
          newSha256: sourceRevisionSha, reason: 'TEST-ONLY 真实工作簿完整替换原明细账',
          reviewer: 'UI-SOURCE-REVIEWER', reviewedAt: '2026-02-01T00:00:00Z',
        },
        {
          operation: 'add', sourceId: 'ledger-extra', newSha256: sourceRevisionSha,
          reason: 'TEST-ONLY 同一真实工作簿新增独立明细账 Sheet',
          reviewer: 'UI-SOURCE-REVIEWER', reviewedAt: '2026-02-01T00:01:00Z',
        },
      ],
    };
    const sourceRevisedTask = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'create-source-revision', viewIds: ['source-revision'],
      input: sourceRevisionInput, sourcePickerId: 'source-revision-path', sourceFileName: FINANCE_FILES.sourceRevision,
      resultViewLabel: '对账结果', expectedTexts: ['ledger-extra', 'replace', 'add', sourceRevisionSha],
      screenshotName: 'finance-cn-ui-source-added-replaced',
    });
    const sourceRevised = engineResult(sourceRevisedTask, 'source-revised');
    const sourceRevisionSourced = sourceRevisedTask.result?.outputs?.['source-revision-sourced']?.sources;
    const sourceRevisionPreviewed = sourceRevisedTask.result?.outputs?.['source-revision-previewed']?.sources;
    const sourceRevisedGrants = taskGrantIds(sourceRevisedTask);
    check('财务 1.6 真实 UI 新增/替换只重读两份变更 Sheet 并生成排他来源审计链', sourceRevised?.revision === 2
      && sourceRevised.parentRequestId === first.requestId && sourceRevised.lineageId === first.lineageId
      && sourceRevised.sources?.length === 4 && sourceRevised.sourceRevisions?.length === 2
      && sourceRevised.sourceRevisions.every((record) => record.revision === 2 && record.newSha256 === sourceRevisionSha)
      && sourceRevised.sourceRevisions.find((record) => record.operation === 'replace')?.expectedPreviousSha256 === sourceHashes.get(ledgerTemplate.path)
      && sourceRevised.reconciliation?.summary?.invoiceTotal === '120.00'
      && sourceRevised.reconciliation?.summary?.ledgerEntryCount === 2
      && sourceRevised.reconciliation?.ledgerEntries?.find((entry) => entry.id === 'L1')?.amount === '70.00'
      && sourceRevised.reconciliation?.ledgerEntries?.some((entry) => entry.id === 'L3' && entry.amount === '5.00')
      && sourceRevised.sources.find((source) => source.id === 'invoice-source')?.provenance?.sha256 === sourceHashes.get(path.join(documentsDir, FINANCE_FILES.invoice))
      && sourceRevisionSourced?.length === 2 && sourceRevisionPreviewed?.length === 2
      && sourceRevisionSourced.every((source) => source.provenance?.originalPath === sourceRevisionPath && source.provenance?.sha256 === sourceRevisionSha)
      && sourceRevisionPreviewed.every((source) => source.table?.totalRows === 2 && source.table?.truncated === false)
      && sourceRevisedGrants.length > taskGrantIds(calculated).length
      && sourceRevised.issues?.filter((issue) => issue.status === 'pending').every((issue) => issue.revision === 2), {
      sources: sourceRevised.sources?.map((source) => ({ id: source.id, sha256: source.provenance?.sha256 })),
      revisions: sourceRevised.sourceRevisions?.map((record) => ({ operation: record.operation, sourceId: record.sourceId })),
    });
    check('财务来源修订不改变原三来源及六来源真实归档', sha256(await fs.readFile(archivePath)) === archiveHash
      && sha256(await fs.readFile(sixSource.ordinaryArchivePath)) === sixSource.ordinaryArchiveHash);

    const sourceReviewedTask = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'submit-review', viewIds: ['human-review'],
      input: { decisions: reviewDrafts(sourceRevised, '已核对新增/替换真实工作簿、冻结哈希与当前重算异常') },
      resultViewLabel: '对账结果', expectedTexts: ['reviewed', '120.00'],
      screenshotName: 'finance-cn-ui-source-revision-reviewed',
    });
    const sourceReviewed = engineResult(sourceReviewedTask, 'reviewed');
    check('财务来源修订后必须完成当前 revision=2 再复核', currentReviewMatches(sourceReviewed, 2)
      && sourceReviewed.reviewSummary?.readyForFinalDelivery === true
      && sourceReviewed.reviewDecisions?.some((decision) => decision.revision === 2)
      && /^[a-f0-9]{64}$/.test(sourceReviewed.resultFingerprint ?? '')
      && sourceReviewed.resultFingerprint !== sourceRevised.resultFingerprint, sourceReviewed.reviewSummary);

    const sourceDelivered = await runWorkspaceObjectSmoke({
      ...context, packId: 'finance-cn', actionId: 'deliver-results', viewIds: ['reconciliation-results'],
      input: { delivery: { mode: 'draft', scope: 'redacted-summary' } }, resultViewLabel: '历史成果',
      expectedTexts: ['已交付文件', '财务脱敏摘要.docx', '财务脱敏摘要.xlsx'],
      screenshotName: 'finance-cn-ui-source-revision-delivered',
    });
    const sourceDeliveryOutputs = sourceDelivered.result?.outputs;
    const sourcePublication = sourceDeliveryOutputs?.published;
    const sourceArchivePath = sourcePublication?.archive?.path;
    const sourceArchiveEntries = unzipSync(await fs.readFile(sourceArchivePath));
    const sourceManifest = JSON.parse(decoder.decode(sourceArchiveEntries['manifest.json']));
    const sourceRun = JSON.parse(decoder.decode(sourceArchiveEntries['run.json']));
    let sourceArtifactsVerified = sourcePublication?.published === true;
    for (const artifact of sourcePublication?.artifacts ?? []) {
      const bytes = await fs.readFile(artifact.path);
      sourceArtifactsVerified = sourceArtifactsVerified && bytes.length === artifact.size && sha256(bytes) === artifact.sha256;
    }
    check('财务新增/替换后来源结果形成真实不可变 DOCX/PDF/XLSX/ZIP 发布', sourceDeliveryOutputs?.prepared?.delivery?.revision === 2
      && sourceDeliveryOutputs.prepared.delivery.review?.readyForFinalDelivery === true
      && sourcePublication?.externalSubmission === false && sourcePublication?.mode === 'draft'
      && sourceDeliveryOutputs?.recorded?.result?.publications?.length === 1
      && sourceDeliveryOutputs.recorded.result.publications[0]?.generationId === sourcePublication.generationId
      && sourceManifest?.generatorVersion === `finance-cn-${release.manifest.version}` && sourceManifest?.revision === 2
      && sourceManifest?.sources?.length === 4 && sourceRun?.result?.counts?.ledgerEntries === 2
      && ['财务脱敏摘要.docx', '财务脱敏摘要.pdf', '财务脱敏摘要.xlsx', 'run.json', 'manifest.json']
        .every((name) => sourceArchiveEntries[name]?.length > 0)
      && sourceArtifactsVerified
      && sha256(await fs.readFile(archivePath)) === archiveHash, {
      generationId: sourcePublication?.generationId, sources: sourceManifest?.sources,
    });
    await saveSample('financeSourceRevisionArchive', sourceArchivePath, '财务来源新增替换复核-v2.zip');

    const grantIds = taskGrantIds(calculated);
    check('财务生命周期复用真实界面任务的来源授权', grantIds.length > 0, { grantIds });
    const historyFiles = [archivePath, ...required.map((name) => publishedByName.get(name).path)];
    const historyHashes = new Map([
      [archivePath, archiveHash],
      ...required.map((name) => [publishedByName.get(name).path, sha256(entries[name])]),
    ]);
    context.financeTourState = {
      historyTaskId: delivered.id,
      historyFiles,
      historyHashes,
      revokeRelease: updateReleases.at(-1),
      expireRun: async () => {
        const current = await active('finance-cn');
        return evaluate(`window.electron.professionalPackRun({requestId:'portal-finance-expired',packId:'finance-cn',executionId:'finance-run',operation:'run',input:${JSON.stringify({
          ...initialInput, operation: 'run', requestId: 'portal-finance-expired-source', revision: 1,
        })},grantIds:${JSON.stringify(grantIds)},actionId:'run-reconciliation',expectedOrigin:${JSON.stringify(current.origin)}})`);
      },
    };
  },
  async runBusiness(context) {
    const state = context.financeTourState;
    context.check('财务真实界面业务链已完成后进入通用生命周期', Boolean(state?.historyTaskId
      && state.historyFiles?.length && state.historyHashes?.size && state.revokeRelease && state.expireRun));
    return {
      historyTaskId: state.historyTaskId,
      historyFiles: state.historyFiles,
      historyHashes: state.historyHashes,
      revokeRelease: state.revokeRelease,
      expireRun: state.expireRun,
    };
  },
};
