import type { AccountingCloseResult } from './accounting-types';

/**
 * Notes (附注) workpaper assembly. Disclosures are assembled ONLY from data the
 * engine already computed (aging, fixed assets, taxes, statement subtotals) —
 * no narrative, estimate, related-party or contingent item is fabricated. This
 * is an internal disclosure workpaper, not a statutory notes package or an audit
 * conclusion. Sections with no underlying data are marked 无记录/not-provided.
 */

export interface NoteTable {
  columns: string[];
  rows: string[][];
}

export interface NoteDisclosure {
  noteId: string;
  title: string;
  /** 关联的报表项目 item keys。 */
  relatedItems: string[];
  narrative?: string;
  table?: NoteTable;
  /** 无底层数据时显式标记，不编造披露内容。 */
  notProvided?: boolean;
}

export interface NotesWorkpaper {
  kind: 'workpaper';
  statement: 'notes';
  disclosures: NoteDisclosure[];
}

export function buildNotesWorkpaper(close: AccountingCloseResult): NotesWorkpaper {
  const disclosures: NoteDisclosure[] = [];

  // 附注1 会计政策（结构性说明，synthetic，非官方准则声明）。
  disclosures.push({
    noteId: 'note-1', title: '会计政策与编制基础（结构性说明）', relatedItems: [],
    narrative: '本工作底稿按用户提供的科目、期初余额与凭证明细，以 Decimal 精确金额编制；报表结构与附注格式为 synthetic/testOnly 参考布局，不代表官方现行会计准则或生产报表口径。金额以人民币元列示，未执行外币折算。',
  });

  // 附注2 应收账款账龄（复用往来辅助与账龄底稿）。
  const receivableBuckets = close.agingBuckets.filter((bucket) => bucket.auxiliary === 'receivable');
  disclosures.push({
    noteId: 'note-2', title: '应收账款及账龄', relatedItems: ['accounts-receivable'],
    ...(receivableBuckets.length ? {
      table: {
        columns: ['账龄区间', '金额(CNY)', '方向', '笔数'],
        rows: receivableBuckets.map((bucket) => [
          `${bucket.minDays}${bucket.maxDays === null ? '天以上' : `–${bucket.maxDays}天`}`,
          bucket.amount, bucket.direction, String(bucket.itemCount),
        ]),
      } as NoteTable,
    } : { notProvided: true }),
  });

  // 附注3 应付账款账龄。
  const payableBuckets = close.agingBuckets.filter((bucket) => bucket.auxiliary === 'payable');
  disclosures.push({
    noteId: 'note-3', title: '应付账款及账龄', relatedItems: ['accounts-payable'],
    ...(payableBuckets.length ? {
      table: {
        columns: ['账龄区间', '金额(CNY)', '方向', '笔数'],
        rows: payableBuckets.map((bucket) => [
          `${bucket.minDays}${bucket.maxDays === null ? '天以上' : `–${bucket.maxDays}天`}`,
          bucket.amount, bucket.direction, String(bucket.itemCount),
        ]),
      } as NoteTable,
    } : { notProvided: true }),
  });

  // 附注4 固定资产（复用固定资产底稿；无卡片时显式 notProvided）。
  disclosures.push({
    noteId: 'note-4', title: '固定资产原值、累计折旧与净值', relatedItems: ['fixed-assets'],
    ...(close.fixedAssets ? {
      table: {
        columns: ['项目', '金额(CNY)'],
        rows: [
          ['期初原值', close.fixedAssets.totals.openingCost],
          ['本期新增', close.fixedAssets.totals.currentPeriodAdditions],
          ['处置原值', close.fixedAssets.totals.disposalCost],
          ['期末原值', close.fixedAssets.totals.closingCost],
          ['期初累计折旧', close.fixedAssets.totals.openingAccumulatedDepreciation],
          ['本期折旧', close.fixedAssets.totals.currentPeriodDepreciation],
          ['处置转出折旧', close.fixedAssets.totals.disposalAccumulatedDepreciation],
          ['期末累计折旧', close.fixedAssets.totals.closingAccumulatedDepreciation],
          ['期末净值', close.fixedAssets.totals.closingNetBookValue],
        ],
      } as NoteTable,
      narrative: '固定资产仅为内部折旧—处置—总账勾稽底稿，不生成正式凭证、不过账，不形成税务折旧结论。',
    } : { notProvided: true }),
  });

  // 附注5 税项（所得税费用，来自多步式利润表；无来源科目时 notProvided，不披露空 0）。
  const incomeTax = close.incomeStatementStatement?.lines.find((line) => line.item === 'income-tax-expense' && line.accountCodes.length > 0);
  disclosures.push({
    noteId: 'note-5', title: '所得税费用', relatedItems: ['income-tax-expense'],
    ...(incomeTax ? {
      table: { columns: ['项目', '本期金额(CNY)'], rows: [['所得税费用', incomeTax.closing]] } as NoteTable,
      narrative: '所得税费用按用户提供的科目发生额列示；不形成税务申报或税务调整结论。',
    } : { notProvided: true }),
  });

  return { kind: 'workpaper', statement: 'notes', disclosures };
}
