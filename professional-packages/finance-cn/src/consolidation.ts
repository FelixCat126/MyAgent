import Decimal from 'decimal.js';
import { formatCny as fmt, toDecimal as d } from './tax/decimalHelpers';

export interface ConsolidationEntityInput {
  entityId: string;
  name: string;
  ownershipPct: number; // 0-100, parent = 100
  revenue: number;
  costOfGoodsSold: number;
  netIncome: number;
  totalAssets: number;
  accountsReceivable: number;
  inventory: number;
  totalLiabilities: number;
  accountsPayable: number;
  equity: number;
}

export interface IntercompanyEliminationInput {
  id: string;
  kind: 'revenue-cogs' | 'ar-ap' | 'unrealized-inventory-profit';
  sellerEntityId: string;
  buyerEntityId: string;
  amount: number;
  /** Only for unrealized-inventory-profit: unsold proportion (0-1) and seller gross margin (0-1) */
  unsoldRatio?: number;
  sellerGrossMargin?: number;
  description?: string;
}

export interface ConsolidationInput {
  groupName: string;
  period: string;
  entities: ConsolidationEntityInput[];
  eliminations?: IntercompanyEliminationInput[];
}

export interface ConsolidationResult {
  schemaVersion: 1;
  groupName: string;
  period: string;
  entityCount: number;
  standaloneTotals: {
    revenue: string;
    costOfGoodsSold: string;
    netIncome: string;
    totalAssets: string;
    totalLiabilities: string;
    equity: string;
  };
  eliminationTotals: {
    revenueCogsEliminated: string;
    arApEliminated: string;
    unrealizedInventoryProfitEliminated: string;
  };
  consolidated: {
    revenue: string;
    costOfGoodsSold: string;
    netIncome: string;
    netIncomeAttributableToParent: string;
    netIncomeAttributableToNci: string;
    totalAssets: string;
    totalLiabilities: string;
    equity: string;
    parentEquity: string;
    nciEquity: string;
    balanceCheckDelta: string;
    balanced: boolean;
  };
  eliminationEntries: Array<{ id: string; debit: string; credit: string; amount: string; description: string }>;
  warnings: string[];
  reportMarkdown: string;
  disclaimer: string;
}

const CONSOLIDATION_DISCLAIMER = '本合并抵销测算仅为集团内部财务工作底稿与试算参考，不构成法定审计合并财务报表或审计意见。';

/**
 * Deterministic Decimal multi-entity consolidation & intercompany elimination engine.
 */
export function runConsolidationElimination(input: ConsolidationInput): ConsolidationResult {
  if (!Array.isArray(input.entities) || input.entities.length < 2) {
    throw new Error('集团合并测算至少需要 2 个法人主体（母公司及至少 1 家子公司）');
  }
  const byId = new Map(input.entities.map((e) => [e.entityId, e]));
  let sRev = new Decimal(0);
  let sCogs = new Decimal(0);
  let sNi = new Decimal(0);
  let sAssets = new Decimal(0);
  let sLiab = new Decimal(0);
  let sEquity = new Decimal(0);
  let nciNi = new Decimal(0);
  let nciEq = new Decimal(0);

  const warnings: string[] = [];
  for (const e of input.entities) {
    if (e.ownershipPct < 0 || e.ownershipPct > 100) throw new Error(`主体 ${e.name} 持股比例必须在 0–100 之间`);
    sRev = sRev.plus(d(e.revenue));
    sCogs = sCogs.plus(d(e.costOfGoodsSold));
    sNi = sNi.plus(d(e.netIncome));
    sAssets = sAssets.plus(d(e.totalAssets));
    sLiab = sLiab.plus(d(e.totalLiabilities));
    sEquity = sEquity.plus(d(e.equity));
    const entityDelta = d(e.totalAssets).minus(d(e.totalLiabilities)).minus(d(e.equity)).abs();
    if (entityDelta.gt('0.01')) {
      warnings.push(`单体报表不平：${e.name} 资产−负债−权益差额=${fmt(entityDelta)}`);
    }
    const nciRatio = new Decimal(100).minus(d(e.ownershipPct)).div(100);
    if (nciRatio.gt(0)) {
      nciNi = nciNi.plus(d(e.netIncome).mul(nciRatio));
      nciEq = nciEq.plus(d(e.equity).mul(nciRatio));
    }
  }

  let elimRevCogs = new Decimal(0);
  let elimArAp = new Decimal(0);
  let elimUnrealized = new Decimal(0);
  const eliminationEntries: ConsolidationResult['eliminationEntries'] = [];

  for (const el of input.eliminations ?? []) {
    if (!byId.has(el.sellerEntityId) || !byId.has(el.buyerEntityId)) {
      throw new Error(`内部交易抵销 ${el.id} 引用了未知主体`);
    }
    if (el.kind === 'revenue-cogs') {
      const amt = Decimal.max(0, d(el.amount));
      elimRevCogs = elimRevCogs.plus(amt);
      eliminationEntries.push({
        id: el.id,
        debit: '营业收入',
        credit: '营业成本',
        amount: fmt(amt),
        description: el.description || `${byId.get(el.sellerEntityId)!.name} → ${byId.get(el.buyerEntityId)!.name} 内部销售抵销`,
      });
    } else if (el.kind === 'ar-ap') {
      const amt = Decimal.max(0, d(el.amount));
      elimArAp = elimArAp.plus(amt);
      eliminationEntries.push({
        id: el.id,
        debit: '应付账款',
        credit: '应收账款',
        amount: fmt(amt),
        description: el.description || `${byId.get(el.sellerEntityId)!.name} ↔ ${byId.get(el.buyerEntityId)!.name} 内部往来抵销`,
      });
    } else if (el.kind === 'unrealized-inventory-profit') {
      const unsold = Decimal.max(0, Decimal.min(1, d(el.unsoldRatio ?? 1)));
      const margin = Decimal.max(0, Decimal.min(1, d(el.sellerGrossMargin ?? 0)));
      const amt = Decimal.max(0, d(el.amount)).mul(unsold).mul(margin);
      elimUnrealized = elimUnrealized.plus(amt);
      eliminationEntries.push({
        id: el.id,
        debit: '营业成本（未实现内部损益）',
        credit: '存货',
        amount: fmt(amt),
        description: el.description || '期末未实现内部交易存货毛利抵销',
      });
      const seller = byId.get(el.sellerEntityId)!;
      const sellerNciRatio = new Decimal(100).minus(d(seller.ownershipPct)).div(100);
      if (sellerNciRatio.gt(0)) {
        nciNi = nciNi.minus(amt.mul(sellerNciRatio));
        nciEq = nciEq.minus(amt.mul(sellerNciRatio));
      }
    }
  }

  const cRev = sRev.minus(elimRevCogs);
  const cCogs = sCogs.minus(elimRevCogs).plus(elimUnrealized);
  const cNi = sNi.minus(elimUnrealized);
  const cAssets = sAssets.minus(elimArAp).minus(elimUnrealized);
  const cLiab = sLiab.minus(elimArAp);
  const cEquity = sEquity.minus(elimUnrealized);
  const parentNi = cNi.minus(nciNi);
  const parentEq = cEquity.minus(nciEq);
  const balanceDelta = cAssets.minus(cLiab).minus(cEquity);
  const balanced = balanceDelta.abs().lte('0.01');
  if (!balanced) warnings.push(`合并试算不平：资产−负债−权益差额=${fmt(balanceDelta)}`);

  const reportMarkdown = [
    `## 集团合并抵销工作底稿：${input.groupName}（${input.period}）`,
    '',
    `- **纳入主体数**：${input.entities.length} 家`,
    `- **合并试算平衡**：${balanced ? '通过（差额 ' + fmt(balanceDelta) + '）' : '未平衡（差额 ' + fmt(balanceDelta) + '）'}`,
    '',
    '| 项目 | 单体汇总 | 抵销调整 | 合并数 |',
    '|------|---------:|---------:|-------:|',
    `| 营业收入 | ${fmt(sRev)} | -${fmt(elimRevCogs)} | ${fmt(cRev)} |`,
    `| 营业成本 | ${fmt(sCogs)} | ${fmt(elimUnrealized.minus(elimRevCogs))} | ${fmt(cCogs)} |`,
    `| 净利润 | ${fmt(sNi)} | -${fmt(elimUnrealized)} | ${fmt(cNi)} |`,
    `| 资产总计 | ${fmt(sAssets)} | -${fmt(elimArAp.plus(elimUnrealized))} | ${fmt(cAssets)} |`,
    `| 负债总计 | ${fmt(sLiab)} | -${fmt(elimArAp)} | ${fmt(cLiab)} |`,
    `| 所有者权益 | ${fmt(sEquity)} | -${fmt(elimUnrealized)} | ${fmt(cEquity)} |`,
    '',
    `- **归母净利润**：${fmt(parentNi)} ｜ **少数股东损益**：${fmt(nciNi)}`,
    `- **归母权益**：${fmt(parentEq)} ｜ **少数股东权益**：${fmt(nciEq)}`,
    '',
    `> ${CONSOLIDATION_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    groupName: input.groupName,
    period: input.period,
    entityCount: input.entities.length,
    standaloneTotals: {
      revenue: fmt(sRev),
      costOfGoodsSold: fmt(sCogs),
      netIncome: fmt(sNi),
      totalAssets: fmt(sAssets),
      totalLiabilities: fmt(sLiab),
      equity: fmt(sEquity),
    },
    eliminationTotals: {
      revenueCogsEliminated: fmt(elimRevCogs),
      arApEliminated: fmt(elimArAp),
      unrealizedInventoryProfitEliminated: fmt(elimUnrealized),
    },
    consolidated: {
      revenue: fmt(cRev),
      costOfGoodsSold: fmt(cCogs),
      netIncome: fmt(cNi),
      netIncomeAttributableToParent: fmt(parentNi),
      netIncomeAttributableToNci: fmt(nciNi),
      totalAssets: fmt(cAssets),
      totalLiabilities: fmt(cLiab),
      equity: fmt(cEquity),
      parentEquity: fmt(parentEq),
      nciEquity: fmt(nciEq),
      balanceCheckDelta: fmt(balanceDelta),
      balanced,
    },
    eliminationEntries,
    warnings,
    reportMarkdown,
    disclaimer: CONSOLIDATION_DISCLAIMER,
  };
}
