import { describe, expect, it } from 'vitest';
import {
  add, annuityPresentValue, canonicalNumber, div, internalRateOfReturn, mul,
  netPresentValue, powInt, presentValue, sub,
} from '../src/financialMath';
import { calculateFinancialRatios } from '../src/ratios';
import { calculateCvp } from '../src/cvp';
import { calculateLeverage } from '../src/leverage';
import { afterTaxDebtCost, calculateWacc, capmEquityCost } from '../src/capitalCost';
import { evaluateInvestment } from '../src/investment';
import { salesPercentageFinancing, sustainableGrowthRate, valueBond, valueStockConstantGrowth, valueStockZeroGrowth } from '../src/valuation';
import type { FinanceBalanceSheetWorkpaper, FinanceIncomeStatementWorkpaper } from '../src/accounting-types';

describe('financialMath decimal primitives', () => {
  it('multiplies, divides and powers without float error', () => {
    expect(mul('0.1', '0.2')).toBe('0.02');
    expect(add('0.1', '0.2')).toBe('0.3');
    expect(sub('1', '0.9')).toBe('0.1');
    expect(div('10', '4', 2)).toBe('2.50');
    expect(powInt('1.05', 2)).toBe('1.1025');
    expect(canonicalNumber('1.500')).toBe('1.5');
  });

  it('rejects division by zero and invalid scale', () => {
    expect(() => div('1', '0', 2)).toThrow('Division by zero');
    expect(() => div('1', '2', -1)).toThrow('Invalid result scale');
  });

  it('discounts single amounts and annuities to known values', () => {
    // 1000 / 1.1^2 = 826.446… → 826.45
    expect(presentValue('1000', '0.1', 2)).toBe('826.45');
    // Annuity PV factor for r=10%, n=3 is 2.48685…; 100 × that ≈ 248.69
    expect(annuityPresentValue('100', '0.1', 3)).toBe('248.69');
    // Zero-rate annuity degenerates to n × payment.
    expect(annuityPresentValue('100', '0', 3)).toBe('300.00');
  });

  it('computes NPV against a hand-checked series', () => {
    // -1000 + 500/1.1 + 600/1.21 = -1000 + 454.5454 + 495.8678 = -49.5868 → -49.59
    expect(netPresentValue('0.1', ['-1000', '500', '600'])).toBe('-49.59');
  });

  it('solves IRR for a well-behaved series and refuses a sign-free series', () => {
    const solved = internalRateOfReturn(['-1000', '500', '600']);
    expect(solved.converged).toBe(true);
    // NPV at the solved rate should be ~0.
    const npvAtRate = netPresentValue(solved.rate!, ['-1000', '500', '600'], 6);
    expect(Math.abs(Number(npvAtRate))).toBeLessThan(0.01);
    const noRoot = internalRateOfReturn(['-1000', '-500', '-600']);
    expect(noRoot.converged).toBe(false);
    expect(noRoot.rate).toBeNull();
  });
});

function balanceSheet(assets: string, liabilities: string, equity: string): FinanceBalanceSheetWorkpaper {
  return {
    kind: 'workpaper', statement: 'balance-sheet', items: [],
    assets, liabilities, mappedEquity: equity, currentEarningsItem: 'retained',
    currentEarnings: '0.00', equity, liabilitiesAndEquity: liabilities,
    difference: '0.00', conserved: true,
  };
}
function incomeStatement(income: string, expense: string): FinanceIncomeStatementWorkpaper {
  return {
    kind: 'workpaper', statement: 'income-statement', items: [],
    income, expense, profit: sub(income, expense), conserved: true,
  };
}

describe('financial ratios with formula reconciliation', () => {
  it('computes zero-config ratios and a self-consistent DuPont decomposition', () => {
    // assets 500, liabilities 250, equity 250; income 1000, expense 900 → profit 100.
    const bs = balanceSheet('500.00', '250.00', '250.00');
    const is = incomeStatement('1000.00', '900.00');
    const ratios = calculateFinancialRatios({ balanceSheet: bs, incomeStatement: is, periodDays: 360 });
    const byCode = new Map(ratios.map((r) => [r.code, r]));
    expect(byCode.get('debt-to-assets')?.value).toBe('0.500000');
    expect(byCode.get('equity-multiplier')?.value).toBe('2.000000');
    expect(byCode.get('debt-to-equity')?.value).toBe('1.000000');
    expect(byCode.get('net-profit-margin')?.value).toBe('0.100000');
    expect(byCode.get('total-asset-turnover')?.value).toBe('2.000000');
    expect(byCode.get('return-on-equity')?.value).toBe('0.400000');
    // DuPont: 0.1 × 2 × 2 = 0.4 must equal the direct ROE (canonical drops trailing zeros).
    expect(byCode.get('dupont-roe')?.value).toBe('0.4');
  });

  it('marks detail ratios unavailable without an explicit mapping instead of guessing accounts', () => {
    const bs = balanceSheet('500.00', '250.00', '250.00');
    const is = incomeStatement('1000.00', '900.00');
    const ratios = calculateFinancialRatios({ balanceSheet: bs, incomeStatement: is, periodDays: 360 });
    const current = ratios.find((r) => r.code === 'current-ratio');
    expect(current?.value).toBeNull();
    expect(current?.unavailableReason).toContain('未配置取数映射');
  });

  it('uses average balances when a prior period is provided', () => {
    const bs = balanceSheet('600.00', '300.00', '300.00');
    const pbs = balanceSheet('400.00', '200.00', '200.00');
    const is = incomeStatement('1000.00', '900.00');
    const ratios = calculateFinancialRatios({ balanceSheet: bs, incomeStatement: is, priorBalanceSheet: pbs, periodDays: 360 });
    const roa = ratios.find((r) => r.code === 'return-on-assets');
    // average assets = (600+400)/2 = 500; ROA = 100/500 = 0.2
    expect(roa?.value).toBe('0.200000');
    expect(roa?.basis).toBe('平均余额');
  });
});

describe('CVP, leverage, capital cost, investment, valuation', () => {
  it('computes break-even and target-profit points', () => {
    // price 10, unit variable 6, fixed 4000 → contribution 4, break-even 1000 units.
    const cvp = calculateCvp({ unitPrice: '10', unitVariableCost: '6', fixedCosts: '4000', volume: '1500', targetProfit: '2000' });
    expect(cvp.contributionPerUnit).toBe('4');
    expect(cvp.contributionMarginRatio).toBe('0.400000');
    expect(cvp.breakEvenUnits).toBe('1000.0000');
    expect(cvp.targetProfitUnits).toBe('1500.0000');
    expect(cvp.safetyMarginUnits).toBe('500');
  });

  it('computes operating, financial and total leverage', () => {
    // EBIT 1000, fixed 500, interest 100 → DOL 1.5, DFL 1000/900, DTL = DOL×DFL.
    const lev = calculateLeverage({ ebit: '1000', fixedOperatingCosts: '500', interestExpense: '100' });
    expect(lev.operatingLeverage).toBe('1.500000');
    expect(lev.financialLeverage).toBe('1.111111');
    expect(lev.totalLeverage).toBe(canonicalNumber(mul('1.500000', '1.111111')));
  });

  it('computes after-tax debt cost, CAPM and WACC', () => {
    expect(afterTaxDebtCost('0.06', '0.25')).toBe('0.045');
    expect(capmEquityCost('0.03', '1.2', '0.10')).toBe('0.114');
    const wacc = calculateWacc([
      { label: 'debt', marketValue: '400', costRate: '0.045' },
      { label: 'equity', marketValue: '600', costRate: '0.114' },
    ]);
    expect(wacc.totalMarketValue).toBe('1000');
    // WACC = 0.4×0.045 + 0.6×0.114 = 0.018 + 0.0684 = 0.0864
    expect(wacc.wacc).toBe('0.0864');
  });

  it('appraises an investment with NPV, IRR and payback', () => {
    const result = evaluateInvestment({ discountRate: '0.1', cashflows: ['-1000', '500', '600'] });
    expect(result.npv).toBe('-49.59');
    expect(result.irrConverged).toBe(true);
    expect(result.paybackPeriod).not.toBeNull();
    // profitability index = (454.545+495.868)/1000 ≈ 0.950413
    expect(result.profitabilityIndex).not.toBeNull();
  });

  it('values bonds and stocks and computes sustainable growth', () => {
    const bond = valueBond({ faceValue: '1000', couponRate: '0.05', yearsToMaturity: 3, yieldRate: '0.05' });
    // At par (coupon == yield) the bond value equals face value (canonical drops trailing zeros).
    expect(bond.value).toBe('1000');
    expect(valueStockZeroGrowth('2', '0.10')).toBe('20.0000');
    expect(valueStockConstantGrowth('2', '0.12', '0.04')).toBe('25.0000');
    expect(() => valueStockConstantGrowth('2', '0.04', '0.12')).toThrow('r > g');
    // ROE 12%, retention 40% → (0.12×0.4)/(1−0.048) = 0.048/0.952 ≈ 0.050420
    expect(sustainableGrowthRate('0.12', '0.4')).toBe('0.050420');
  });

  it('computes sales-percentage external financing need', () => {
    const efn = salesPercentageFinancing({
      currentSales: '1000', nextSales: '1200', assetToSalesRatio: '0.8',
      spontaneousLiabToSalesRatio: '0.2', netProfitMargin: '0.1', retentionRatio: '0.5',
    });
    // ΔSales=200; assetIncrease=160; liabIncrease=40; retained=1200×0.1×0.5=60; EFN=160-40-60=60
    expect(efn.externalFinancingNeed).toBe('60');
  });
});
