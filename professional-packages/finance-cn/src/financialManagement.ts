import type { AccountingCloseResult } from './accounting-types';
import { calculateFinancialRatios, type FinanceRatioDetailPolicy, type FinanceRatioResult } from './ratios';
import { calculateCvp, type FinanceCvpInput, type FinanceCvpResult } from './cvp';
import { calculateLeverage, type FinanceLeverageInput, type FinanceLeverageResult } from './leverage';
import { afterTaxDebtCost, calculateWacc, capmEquityCost, type FinanceCapitalComponent, type FinanceWaccResult } from './capitalCost';
import { evaluateInvestment, type FinanceInvestmentInput, type FinanceInvestmentResult } from './investment';
import {
  salesPercentageFinancing, sustainableGrowthRate, valueBond, valueStockConstantGrowth, valueStockZeroGrowth,
  type FinanceBondInput, type FinanceBondResult, type FinanceSalesPercentageInput, type FinanceSalesPercentageResult,
} from './valuation';
import type { Numeric } from './financialMath';

/**
 * Aggregated financial-management (CPA 财管) computation. Ratios are derived from
 * the accounting-close workpapers; CVP / leverage / capital cost / investment /
 * valuation are independent parameter-driven tools. Nothing is inferred from
 * documents and no value is fabricated; unmapped detail ratios report an
 * explicit unavailableReason instead of guessing accounts.
 */
export interface FinanceManagementInput {
  /** true derives zero-config ratios; an object also enables detail ratios. */
  ratios?: boolean | { detailPolicy?: FinanceRatioDetailPolicy };
  cvp?: FinanceCvpInput;
  leverage?: FinanceLeverageInput;
  capitalCost?: {
    afterTaxDebt?: { preTaxRate: Numeric; taxRate: Numeric };
    capm?: { riskFreeRate: Numeric; beta: Numeric; marketReturn: Numeric };
    wacc?: FinanceCapitalComponent[];
  };
  investment?: FinanceInvestmentInput;
  valuation?: {
    bond?: FinanceBondInput;
    stockZeroGrowth?: { dividend: Numeric; requiredReturn: Numeric };
    stockConstantGrowth?: { nextDividend: Numeric; requiredReturn: Numeric; growthRate: Numeric };
    salesPercentage?: FinanceSalesPercentageInput;
    sustainableGrowth?: { roe: Numeric; retentionRatio: Numeric };
  };
}

export interface FinanceManagementResult {
  ratios?: FinanceRatioResult[];
  cvp?: FinanceCvpResult;
  leverage?: FinanceLeverageResult;
  capitalCost?: {
    afterTaxDebtCost?: Numeric;
    capmEquityCost?: Numeric;
    wacc?: FinanceWaccResult;
  };
  investment?: FinanceInvestmentResult;
  valuation?: {
    bond?: FinanceBondResult;
    stockZeroGrowth?: Numeric;
    stockConstantGrowth?: Numeric;
    salesPercentage?: FinanceSalesPercentageResult;
    sustainableGrowthRate?: Numeric;
  };
}

export interface FinanceManagementContext {
  accountingClose?: AccountingCloseResult;
  /** Civil days in the period for turnover-day ratios. */
  periodDays: number;
}

export function calculateFinancialManagement(
  input: FinanceManagementInput,
  context: FinanceManagementContext,
): FinanceManagementResult {
  const result: FinanceManagementResult = {};
  if (input.ratios) {
    if (!context.accountingClose) throw new Error('财务比率需要期末结账结果；请先提供完整结账来源');
    result.ratios = calculateFinancialRatios({
      balanceSheet: context.accountingClose.balanceSheetWorkpaper,
      incomeStatement: context.accountingClose.incomeStatementWorkpaper,
      detailPolicy: typeof input.ratios === 'object' ? input.ratios.detailPolicy : undefined,
      periodDays: context.periodDays,
    });
  }
  if (input.cvp) result.cvp = calculateCvp(input.cvp);
  if (input.leverage) result.leverage = calculateLeverage(input.leverage);
  if (input.capitalCost) {
    const capitalCost: NonNullable<FinanceManagementResult['capitalCost']> = {};
    if (input.capitalCost.afterTaxDebt) {
      capitalCost.afterTaxDebtCost = afterTaxDebtCost(input.capitalCost.afterTaxDebt.preTaxRate, input.capitalCost.afterTaxDebt.taxRate);
    }
    if (input.capitalCost.capm) {
      const { riskFreeRate, beta, marketReturn } = input.capitalCost.capm;
      capitalCost.capmEquityCost = capmEquityCost(riskFreeRate, beta, marketReturn);
    }
    if (input.capitalCost.wacc) capitalCost.wacc = calculateWacc(input.capitalCost.wacc);
    result.capitalCost = capitalCost;
  }
  if (input.investment) result.investment = evaluateInvestment(input.investment);
  if (input.valuation) {
    const valuation: NonNullable<FinanceManagementResult['valuation']> = {};
    if (input.valuation.bond) valuation.bond = valueBond(input.valuation.bond);
    if (input.valuation.stockZeroGrowth) {
      valuation.stockZeroGrowth = valueStockZeroGrowth(input.valuation.stockZeroGrowth.dividend, input.valuation.stockZeroGrowth.requiredReturn);
    }
    if (input.valuation.stockConstantGrowth) {
      const { nextDividend, requiredReturn, growthRate } = input.valuation.stockConstantGrowth;
      valuation.stockConstantGrowth = valueStockConstantGrowth(nextDividend, requiredReturn, growthRate);
    }
    if (input.valuation.salesPercentage) valuation.salesPercentage = salesPercentageFinancing(input.valuation.salesPercentage);
    if (input.valuation.sustainableGrowth) {
      valuation.sustainableGrowthRate = sustainableGrowthRate(input.valuation.sustainableGrowth.roe, input.valuation.sustainableGrowth.retentionRatio);
    }
    result.valuation = valuation;
  }
  return result;
}
