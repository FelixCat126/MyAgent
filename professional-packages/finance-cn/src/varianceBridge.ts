import { formatCny as fmt, toDecimal as d } from './tax/decimalHelpers';

export interface VarianceBridgeInput {
  entityName: string;
  period: string;
  budgetVolume: number;
  actualVolume: number;
  budgetUnitPrice: number;
  actualUnitPrice: number;
  budgetUnitCost: number;
  actualUnitCost: number;
  budgetOpex: number;
  actualOpex: number;
  openingCash?: number;
  monthlyNetCashFlows?: Array<{ month: string; netCashFlow: number }>;
}

export interface VarianceBridgeResult {
  schemaVersion: 1;
  entityName: string;
  period: string;
  budgetOperatingProfit: string;
  actualOperatingProfit: string;
  totalProfitVariance: string;
  volumeVariance: string;
  priceVariance: string;
  unitCostVariance: string;
  opexVariance: string;
  reconciled: boolean;
  cashForecast?: {
    openingCash: string;
    endingCash: string;
    minCashBalance: string;
    minCashMonth: string;
    negativeCashAlert: boolean;
    timeline: Array<{ month: string; netCashFlow: string; endingCash: string }>;
  };
  reportMarkdown: string;
  disclaimer: string;
}

const VARIANCE_DISCLAIMER = '本预算差异桥与现金流滚存预测仅供企业内部经营分析与 CFO 决策参考，不构成法定审计报告或对外盈利预测。';

/**
 * Exact Decimal Price-Volume-Cost-OpEx Profit Variance Bridge + 12-period cash trough forecast.
 */
export function runVarianceBridgeAndCashForecast(input: VarianceBridgeInput): VarianceBridgeResult {
  const bVol = d(input.budgetVolume);
  const aVol = d(input.actualVolume);
  const bP = d(input.budgetUnitPrice);
  const aP = d(input.actualUnitPrice);
  const bC = d(input.budgetUnitCost);
  const aC = d(input.actualUnitCost);
  const bOpex = d(input.budgetOpex);
  const aOpex = d(input.actualOpex);

  const bProfit = bVol.mul(bP.minus(bC)).minus(bOpex);
  const aProfit = aVol.mul(aP.minus(aC)).minus(aOpex);
  const totalVar = aProfit.minus(bProfit);

  const volVar = aVol.minus(bVol).mul(bP.minus(bC));
  const priceVar = aP.minus(bP).mul(aVol);
  const costVar = bC.minus(aC).mul(aVol); // favorable when actual cost < budget cost
  const opexVar = bOpex.minus(aOpex); // favorable when actual opex < budget opex
  const bridgeSum = volVar.plus(priceVar).plus(costVar).plus(opexVar);
  const reconciled = totalVar.minus(bridgeSum).abs().lte('0.01');

  let cashForecast: VarianceBridgeResult['cashForecast'];
  if (input.openingCash !== undefined && Array.isArray(input.monthlyNetCashFlows) && input.monthlyNetCashFlows.length > 0) {
    let balance = d(input.openingCash);
    let minBal = balance;
    let minMonth = '期初';
    const timeline: Array<{ month: string; netCashFlow: string; endingCash: string }> = [];
    for (const row of input.monthlyNetCashFlows) {
      const flow = d(row.netCashFlow);
      balance = balance.plus(flow);
      if (balance.lt(minBal)) {
        minBal = balance;
        minMonth = row.month;
      }
      timeline.push({ month: row.month, netCashFlow: fmt(flow), endingCash: fmt(balance) });
    }
    cashForecast = {
      openingCash: fmt(d(input.openingCash)),
      endingCash: fmt(balance),
      minCashBalance: fmt(minBal),
      minCashMonth: minMonth,
      negativeCashAlert: minBal.lt(0),
      timeline,
    };
  }

  const reportMarkdown = [
    `## 预算差异桥（Variance Bridge）与现金流预测：${input.entityName}（${input.period}）`,
    '',
    `- **预算营业利润**：${fmt(bProfit)} ｜ **实际营业利润**：${fmt(aProfit)} ｜ **总差异**：${fmt(totalVar)}（勾稽${reconciled ? '一致' : '异常'}）`,
    '',
    '| 差异驱动因素 | 影响金额（元） | 方向 |',
    '|--------------|---------------:|------|',
    `| 销量差异 (Volume) | ${fmt(volVar)} | ${volVar.gte(0) ? '有利' : '不利'} |`,
    `| 单价差异 (Price) | ${fmt(priceVar)} | ${priceVar.gte(0) ? '有利' : '不利'} |`,
    `| 单位成本差异 (Unit Cost) | ${fmt(costVar)} | ${costVar.gte(0) ? '有利' : '不利'} |`,
    `| 期间费用差异 (OpEx) | ${fmt(opexVar)} | ${opexVar.gte(0) ? '有利' : '不利'} |`,
    ...(cashForecast ? [
      '',
      `### 滚动现金流预警`,
      `- **期初现金**：${cashForecast.openingCash} ｜ **期末现金**：${cashForecast.endingCash} ｜ **最低现金谷值**：${cashForecast.minCashBalance}（${cashForecast.minCashMonth}）${cashForecast.negativeCashAlert ? ' ⚠️ 存在资金链断裂风险！' : ''}`,
    ] : []),
    '',
    `> ${VARIANCE_DISCLAIMER}`,
  ].join('\n');

  return {
    schemaVersion: 1,
    entityName: input.entityName,
    period: input.period,
    budgetOperatingProfit: fmt(bProfit),
    actualOperatingProfit: fmt(aProfit),
    totalProfitVariance: fmt(totalVar),
    volumeVariance: fmt(volVar),
    priceVariance: fmt(priceVar),
    unitCostVariance: fmt(costVar),
    opexVariance: fmt(opexVar),
    reconciled,
    ...(cashForecast ? { cashForecast } : {}),
    reportMarkdown,
    disclaimer: VARIANCE_DISCLAIMER,
  };
}
