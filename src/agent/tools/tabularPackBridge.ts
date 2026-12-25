/**
 * Deterministic RFC-4180 CSV parser & structured payload mappers allowing
 * uploaded spreadsheets/CSVs to feed QuickJS professional pack engines directly
 * without LLM digit transcription or truncation errors.
 */

export interface ParsedCsvTable {
  headers: string[];
  rows: Array<Record<string, string>>;
}

export function parseCsvTable(csvText: string): ParsedCsvTable {
  const input = String(csvText ?? '').replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === ',') { row.push(field.trim()); field = ''; continue; }
    if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) records.push(row);
      row = [];
      field = '';
      continue;
    }
    if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) records.push(row);
      row = [];
      field = '';
      continue;
    }
    field += ch;
  }
  row.push(field.trim());
  if (row.some((cell) => cell !== '')) records.push(row);

  if (records.length === 0) return { headers: [], rows: [] };
  const headers = records[0].map((h, idx) => h || `col_${idx + 1}`);
  const rows = records.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => { obj[h] = cells[idx] ?? ''; });
    return obj;
  });
  return { headers, rows };
}

function toNumber(raw: string): number | null {
  const cleaned = String(raw ?? '').replace(/[,\s¥$€]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function mapCsvToBenfordPayload(csvText: string, amountColumn?: string): { action: 'finance-benford-audit'; amounts: number[]; columnUsed: string } {
  const table = parseCsvTable(csvText);
  if (!table.headers.length) throw new Error('CSV 为空');
  const col = amountColumn
    ?? table.headers.find((h) => /金额|amount|value|total|借方|贷方|发生额/i.test(h))
    ?? table.headers[0];
  const amounts = table.rows.map((r) => toNumber(r[col])).filter((v): v is number => v !== null && v !== 0);
  if (amounts.length < 10) throw new Error(`列「${col}」有效非零数值不足 10 条（当前 ${amounts.length} 条）`);
  return { action: 'finance-benford-audit', amounts, columnUsed: col };
}

export function mapCsvToTrialBalancePayload(csvText: string): {
  action: 'finance-cashflow-mus';
  trialBalance: Array<{ accountCode: string; accountName: string; debit: number; credit: number }>;
} {
  const table = parseCsvTable(csvText);
  if (!table.rows.length) throw new Error('试算平衡 CSV 为空');
  const codeCol = table.headers.find((h) => /科目编码|code|acct/i.test(h)) ?? table.headers[0];
  const nameCol = table.headers.find((h) => /科目名称|name|account/i.test(h)) ?? table.headers[1] ?? codeCol;
  const debitCol = table.headers.find((h) => /借方|debit/i.test(h));
  const creditCol = table.headers.find((h) => /贷方|credit/i.test(h));
  if (!debitCol || !creditCol) throw new Error('试算平衡 CSV 须包含「借方/debit」与「贷方/credit」列');
  const trialBalance = table.rows.map((r) => ({
    accountCode: r[codeCol] ?? '',
    accountName: r[nameCol] ?? '',
    debit: toNumber(r[debitCol]) ?? 0,
    credit: toNumber(r[creditCol]) ?? 0,
  }));
  return { action: 'finance-cashflow-mus', trialBalance };
}

export function mapCsvToMedicalDatasetPayload(csvText: string, datasetName = '上传医学数据表'): {
  operation: 'run';
  requestId: string;
  revision: 1;
  research: { studyTitle: string; datasets: Array<{ datasetName: string; csvContent: string }> };
} {
  const table = parseCsvTable(csvText);
  if (!table.headers.length || !table.rows.length) throw new Error('医学数据 CSV 缺少表头或样本行');
  return {
    operation: 'run',
    requestId: `med-csv-${Date.now()}`,
    revision: 1,
    research: {
      studyTitle: datasetName,
      datasets: [{ datasetName, csvContent: csvText }],
    },
  };
}
