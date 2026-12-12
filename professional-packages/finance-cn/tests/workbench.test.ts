import { describe, expect, it } from 'vitest';
import { calculateFinanceWorkbench, type FinanceWorkbenchRequest } from '../src/workbench';
import { prepareFinanceWorkbenchDelivery } from '../src/workbenchDelivery';
import { runFinanceEngine } from '../src/engine';
import { validateRolePackData } from '../../../src/features/rolePacks/evaluator';
import { FINANCE_CN_ROLE_PACK } from '../role-pack-source';

describe('CPA 财管独立工作台', () => {
  it('CVP 反求销量、情景和敏感性都按同一 Decimal 公式回放', () => {
    const result = calculateFinanceWorkbench({
      calculator: 'cvp',
      input: { unitPrice: '10', unitVariableCost: '6', fixedCosts: '4000', volume: '1000' },
      solve: { output: 'cvp.profit', target: '2000', parameter: 'cvp.volume' },
      scenarios: [{ id: 'price-up', label: '单价上升', overrides: { 'cvp.unitPrice': '12' } }],
      sensitivity: { parameter: 'cvp.volume', values: ['1000', '1500', '2000'], output: 'cvp.profit' },
    });
    expect(result.forward.cvp?.breakEvenUnits).toBe('1000.0000');
    expect(result.solve).toMatchObject({
      status: 'solved', value: '1500', verifiedValue: '2000', parameter: 'cvp.volume',
    });
    expect(result.scenarioRows[0]).toMatchObject({
      id: 'price-up', value: '666.6667', delta: '-333.3333', status: 'ok', inputs: { 'cvp.unitPrice': '12' },
    });
    expect(result.sensitivityRows.map((row) => row.value)).toEqual(['0', '2000', '4000']);
    expect(result.sensitivityRows.map((row) => row.delta)).toEqual(['0', '2000', '4000']);
    expect(result.trace.map((node) => node.nodeId)).toContain('cvp.contribution');
    expect(result.trace.every((node) => node.sourceRefs.every((ref) => ref.kind === 'user-parameter'))).toBe(true);
    expect(result.boundary).toContain('不是已验真材料');
  });

  it('CAPM 与 WACC 反求均按现有舍入顺序正向验证', () => {
    const capm = calculateFinanceWorkbench({
      calculator: 'capital-cost',
      input: { capm: { riskFreeRate: '0.03', beta: '1.2', marketReturn: '0.10' } },
      solve: { output: 'capitalCost.capmEquityCost', target: '0.15', parameter: 'capitalCost.capm.beta' },
    });
    expect(capm.forward.capitalCost?.capmEquityCost).toBe('0.114');
    expect(capm.solve).toMatchObject({ status: 'solved', value: '1.71428571', verifiedValue: '0.1499999997', residual: '-0.0000000003' });

    const wacc = calculateFinanceWorkbench({
      calculator: 'capital-cost',
      input: { wacc: [
        { label: 'debt', marketValue: '400', costRate: '0.045' },
        { label: 'equity', marketValue: '600', costRate: '0.114' },
      ] },
      solve: { output: 'capitalCost.wacc.wacc', target: '0.09', parameter: 'capitalCost.wacc[1].costRate' },
    });
    expect(wacc.forward.capitalCost?.wacc?.wacc).toBe('0.0864');
    expect(wacc.solve).toMatchObject({ status: 'solved', value: '0.12', verifiedValue: '0.09' });
  });

  it('DOL、DFL、DTL 的七个白名单反求组合都经原正向函数精确回代', () => {
    const cases: Array<{
      output: string; parameter: string; target: string; value: string;
      input: { ebit: string; fixedOperatingCosts: string; interestExpense: string };
    }> = [
      { output: 'leverage.operatingLeverage', parameter: 'leverage.ebit', target: '1.5', value: '1000', input: { ebit: '100', fixedOperatingCosts: '500', interestExpense: '0' } },
      { output: 'leverage.operatingLeverage', parameter: 'leverage.fixedOperatingCosts', target: '1.5', value: '500', input: { ebit: '1000', fixedOperatingCosts: '0', interestExpense: '0' } },
      { output: 'leverage.financialLeverage', parameter: 'leverage.ebit', target: '1.25', value: '1000', input: { ebit: '100', fixedOperatingCosts: '0', interestExpense: '200' } },
      { output: 'leverage.financialLeverage', parameter: 'leverage.interestExpense', target: '1.25', value: '200', input: { ebit: '1000', fixedOperatingCosts: '0', interestExpense: '0' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.ebit', target: '1.5', value: '1000', input: { ebit: '100', fixedOperatingCosts: '500', interestExpense: '0' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.fixedOperatingCosts', target: '1.5', value: '500', input: { ebit: '1000', fixedOperatingCosts: '0', interestExpense: '0' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.interestExpense', target: '1.5', value: '0', input: { ebit: '1000', fixedOperatingCosts: '500', interestExpense: '100' } },
    ];
    for (const testCase of cases) {
      const result = calculateFinanceWorkbench({
        calculator: 'leverage', input: testCase.input,
        solve: { output: testCase.output, parameter: testCase.parameter, target: testCase.target },
      });
      expect(result.solve, `${testCase.output} → ${testCase.parameter}`).toMatchObject({
        status: 'solved', value: testCase.value, verifiedValue: testCase.target,
        residual: '0', verification: 'exact',
      });
    }
  });

  it('DTL 保留原 DOL/DFL 双重舍入残差、不可变输入和可验证导出', () => {
    const input = { ebit: '1000', fixedOperatingCosts: '0', interestExpense: '100' };
    const original = structuredClone(input);
    const result = calculateFinanceWorkbench({
      calculator: 'leverage', input,
      solve: { output: 'leverage.totalLeverage', target: '1.666667', parameter: 'leverage.fixedOperatingCosts' },
    });
    expect(result.solve).toMatchObject({
      status: 'solved', value: '500.0003', verifiedValue: '1.6666665',
      residual: '-0.0000005', verification: 'rounded-residual',
    });
    expect(result.forward.leverage?.totalLeverage).toBe('1.111111');
    expect(input).toEqual(original);
    expect(result.boundary).toContain('residual 非零时不宣称精确命中');
    expect(calculateFinanceWorkbench({
      calculator: 'leverage', input,
      solve: { output: 'leverage.totalLeverage', target: '1.5', parameter: 'leverage.fixedOperatingCosts' },
    }).fingerprint).not.toBe(result.fingerprint);

    const delivery = prepareFinanceWorkbenchDelivery(result);
    expect(delivery.document.content.text).toContain('rounded-residual');
    expect(delivery.document.content.text).toContain('-0.0000005');
    expect(delivery.workbook.sheets.find((sheet) => sheet.name === '反求')?.rows[0]).toEqual(expect.arrayContaining([
      '500.0003', '1.6666665', '-0.0000005', 'rounded-residual',
    ]));
    expect(delivery.workbook.sheets.find((sheet) => sheet.name === '公式追溯')?.rows
      .some((row) => row.includes(result.solve!.expression))).toBe(true);
    for (const [schema, value] of [['finance-workbench-input', {
      calculator: 'leverage', input,
      solve: { output: 'leverage.totalLeverage', target: '1.666667', parameter: 'leverage.fixedOperatingCosts' },
    }], ['finance-workbench-result', result]] as const) {
      expect(validateRolePackData(FINANCE_CN_ROLE_PACK.schemas[schema], value), schema).toEqual([]);
    }
  });

  it('杠杆退化方程区分无根、连续无穷解、固定非法域与非白名单组合', () => {
    const base = { ebit: '1000', fixedOperatingCosts: '500', interestExpense: '100' };
    const cases: Array<{
      output: string; parameter: string; target: string; status: 'no-root' | 'non-unique' | 'invalid';
      input?: { ebit: string; fixedOperatingCosts: string; interestExpense: string };
    }> = [
      { output: 'leverage.operatingLeverage', parameter: 'leverage.ebit', target: '1', status: 'no-root' },
      { output: 'leverage.operatingLeverage', parameter: 'leverage.ebit', target: '1', status: 'non-unique', input: { ...base, fixedOperatingCosts: '0' } },
      { output: 'leverage.operatingLeverage', parameter: 'leverage.ebit', target: '2', status: 'no-root', input: { ...base, fixedOperatingCosts: '0' } },
      { output: 'leverage.financialLeverage', parameter: 'leverage.ebit', target: '1', status: 'no-root' },
      { output: 'leverage.financialLeverage', parameter: 'leverage.ebit', target: '1', status: 'non-unique', input: { ...base, interestExpense: '0' } },
      { output: 'leverage.financialLeverage', parameter: 'leverage.ebit', target: '2', status: 'no-root', input: { ...base, interestExpense: '0' } },
      { output: 'leverage.financialLeverage', parameter: 'leverage.interestExpense', target: '0', status: 'no-root' },
      { output: 'leverage.financialLeverage', parameter: 'leverage.interestExpense', target: '0', status: 'non-unique', input: { ...base, ebit: '0' } },
      { output: 'leverage.financialLeverage', parameter: 'leverage.interestExpense', target: '1', status: 'no-root', input: { ...base, ebit: '0' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.ebit', target: '1', status: 'no-root' },
      { output: 'leverage.totalLeverage', parameter: 'leverage.ebit', target: '1', status: 'non-unique', input: { ...base, fixedOperatingCosts: '0', interestExpense: '0' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.ebit', target: '2', status: 'no-root', input: { ...base, fixedOperatingCosts: '0', interestExpense: '0' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.fixedOperatingCosts', target: '1', status: 'invalid', input: { ...base, ebit: '0' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.fixedOperatingCosts', target: '1', status: 'invalid', input: { ...base, ebit: '100', interestExpense: '100' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.interestExpense', target: '1', status: 'invalid', input: { ...base, ebit: '0' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.interestExpense', target: '0', status: 'no-root' },
      { output: 'leverage.totalLeverage', parameter: 'leverage.interestExpense', target: '0', status: 'non-unique', input: { ...base, fixedOperatingCosts: '-1000' } },
      { output: 'leverage.totalLeverage', parameter: 'leverage.interestExpense', target: '1', status: 'no-root', input: { ...base, fixedOperatingCosts: '-1000' } },
      { output: 'leverage.operatingLeverage', parameter: 'leverage.interestExpense', target: '1.5', status: 'invalid' },
      { output: 'leverage.financialLeverage', parameter: 'leverage.fixedOperatingCosts', target: '1.5', status: 'invalid' },
      { output: 'leverage.dol', parameter: 'leverage.ebit', target: '1.5', status: 'invalid' },
    ];
    for (const testCase of cases) {
      const result = calculateFinanceWorkbench({
        calculator: 'leverage', input: testCase.input ?? base,
        solve: { output: testCase.output, parameter: testCase.parameter, target: testCase.target },
      });
      expect(result.solve, `${testCase.output} → ${testCase.parameter} / ${testCase.target}`).toMatchObject({
        status: testCase.status, value: null, verifiedValue: null,
      });
      expect(result.solve?.verification).toBeUndefined();
      if (testCase.status === 'non-unique') expect(result.solve?.reason).toContain('连续无穷解');
    }
  });

  it('杠杆奇点警告进入结果和导出，敏感性保留 null 而不是伪造数值', () => {
    const result = calculateFinanceWorkbench({
      calculator: 'leverage', input: { ebit: '0', fixedOperatingCosts: '500', interestExpense: '1' },
      solve: { output: 'leverage.totalLeverage', target: '1', parameter: 'leverage.fixedOperatingCosts' },
      sensitivity: { parameter: 'leverage.ebit', values: ['0', '1000'], output: 'leverage.operatingLeverage' },
    });
    expect(result.warnings).toEqual(expect.arrayContaining(['EBIT 为零，经营杠杆无意义', '税前利润为负，财务杠杆为负值，解释时需谨慎']));
    expect(result.solve).toMatchObject({ status: 'invalid', value: null });
    expect(result.sensitivityRows.map((row) => [row.status, row.value])).toEqual([['ok', null], ['ok', '1.500000']]);
    const delivery = prepareFinanceWorkbenchDelivery(result);
    expect(delivery.document.content.text).toContain('## 边界警告');
    expect(delivery.document.content.text).toContain('EBIT 为零，经营杠杆无意义');
    expect(delivery.workbook.sheets.find((sheet) => sheet.name === '声明')?.rows).toEqual(expect.arrayContaining([
      ['边界警告', 'EBIT 为零，经营杠杆无意义'],
      ['边界警告', '税前利润为负，财务杠杆为负值，解释时需谨慎'],
    ]));
  });

  it('投资目标 NPV 与债券目标价值复用 IRR，并明确无根失败', () => {
    const investment = calculateFinanceWorkbench({
      calculator: 'investment',
      input: { discountRate: '0.1', cashflows: ['-1000', '500', '600'] },
      solve: { output: 'investment.npv', target: '0', parameter: 'investment.discountRate' },
      sensitivity: { parameter: 'investment.discountRate', values: ['0.05', '0.1', '0.2'] },
    });
    expect(investment.forward.investment?.npv).toBe('-49.59');
    expect(investment.solve?.status).toBe('solved');
    expect(investment.solve?.verifiedValue).toBe('0');
    expect(investment.sensitivityRows).toHaveLength(3);
    expect(investment.sensitivityRows[1]).toMatchObject({ value: '-49.59', delta: '0', status: 'ok' });

    const noRoot = calculateFinanceWorkbench({
      calculator: 'investment',
      input: { discountRate: '0.1', cashflows: ['-1000', '-500'] },
      solve: { output: 'investment.npv', target: '0', parameter: 'investment.discountRate' },
    });
    expect(noRoot.solve).toMatchObject({ status: 'no-root', value: null, verifiedValue: null });

    const bond = calculateFinanceWorkbench({
      calculator: 'valuation',
      input: { bond: { faceValue: '1000', couponRate: '0.05', yearsToMaturity: 3, yieldRate: '0.05' } },
      solve: { output: 'valuation.bond.value', target: '1000', parameter: 'valuation.bond.yieldRate' },
    });
    expect(bond.forward.valuation?.bond?.value).toBe('1000');
    expect(bond.solve).toMatchObject({ status: 'solved', verifiedValue: '1000' });
  });

  it('股票目标价值反求必要收益率并保留估值边界', () => {
    const constant = calculateFinanceWorkbench({
      calculator: 'valuation',
      input: { stockConstantGrowth: { nextDividend: '2', requiredReturn: '0.12', growthRate: '0.04' } },
      solve: { output: 'valuation.stockConstantGrowth', target: '50', parameter: 'valuation.stockConstantGrowth.requiredReturn' },
    });
    expect(constant.forward.valuation?.stockConstantGrowth).toBe('25.0000');
    expect(constant.solve).toMatchObject({ status: 'solved', value: '0.08', verifiedValue: '50', residual: '0' });

    const zeroGrowth = calculateFinanceWorkbench({
      calculator: 'valuation',
      input: { stockZeroGrowth: { dividend: '2', requiredReturn: '0.10' } },
      solve: { output: 'valuation.stockZeroGrowth', target: '40', parameter: 'valuation.stockZeroGrowth.requiredReturn' },
    });
    expect(zeroGrowth.solve).toMatchObject({ status: 'solved', value: '0.05', verifiedValue: '40', residual: '0' });
  });

  it('拒绝非法路径、百分比、未知反求和不修改原始输入', () => {
    const input = { unitPrice: '10', unitVariableCost: '6', fixedCosts: '4000', volume: '1000' };
    const original = structuredClone(input);
    expect(() => calculateFinanceWorkbench({
      calculator: 'cvp', input,
      scenarios: [{ id: 'bad', label: '非法', overrides: { 'cvp.unknown': '1' } }],
    })).toThrow(/不允许修改/);
    expect(input).toEqual(original);
    expect(() => calculateFinanceWorkbench({
      calculator: 'cvp', input: { ...input, unitPrice: '10%' },
    })).toThrow(/百分比/);
    expect(() => calculateFinanceWorkbench({
      calculator: 'cvp', input,
      scenarios: [{ id: 'unsafe', label: '不安全', overrides: JSON.parse('{"__proto__":"1"}') }],
    })).toThrow();
    const invalid = calculateFinanceWorkbench({
      calculator: 'cvp', input,
      solve: { output: 'cvp.profit', target: '0', parameter: 'cvp.unitPrice' },
    });
    expect(invalid.solve).toMatchObject({ status: 'invalid', value: null });
  });

  it('fingerprint 对输入、情景和敏感性稳定且可区分', () => {
    const base: FinanceWorkbenchRequest = {
      calculator: 'investment', input: { discountRate: '0.1', cashflows: ['-1000', '500', '600'] },
    };
    const first = calculateFinanceWorkbench(base);
    expect(calculateFinanceWorkbench(base).fingerprint).toBe(first.fingerprint);
    expect(calculateFinanceWorkbench({
      ...base, input: { discountRate: '0.12', cashflows: ['-1000', '500', '600'] },
    }).fingerprint).not.toBe(first.fingerprint);
    expect(calculateFinanceWorkbench({
      ...base, sensitivity: { parameter: 'investment.discountRate', values: ['0.1', '0.12'] },
    }).fingerprint).not.toBe(first.fingerprint);
  });

  it('独立 engine action 生成真实导出计划且通过公开 schema，不创建月结 checkpoint', () => {
    const workbench: FinanceWorkbenchRequest = {
      calculator: 'cvp',
      input: { unitPrice: '10', unitVariableCost: '6', fixedCosts: '4000', volume: '1000' },
      solve: { output: 'cvp.profit', target: '2000', parameter: 'cvp.volume' },
      sensitivity: { parameter: 'cvp.volume', values: ['1000', '1500'], output: 'cvp.profit' },
    };
    const run = runFinanceEngine({
      operation: 'run', action: 'run-financial-workbench', requestId: 'workbench-engine', revision: 1, workbench,
      sources: [{ id: '' }, { id: '' }, { id: '' }],
    } as never);
    expect(run).not.toHaveProperty('checkpoint');
    expect(run.output).not.toHaveProperty('result');
    const result = (run.output as unknown as { workbench: { requestId: string; fingerprint: string } }).workbench;
    expect(result.requestId).toBe('workbench-engine');
    expect(run.output).toMatchObject({ document: { name: '财管工作台计算底稿.docx' }, pdf: { name: '财管工作台计算底稿.pdf' }, workbook: { name: '财管工作台计算底稿.xlsx' } });
    expect(run.output.workbook!.sheets.map((sheet) => sheet.name)).toEqual(['计算摘要', '公式追溯', '反求', '情景比较', '敏感性分析', '声明']);
    expect(JSON.stringify(run.output)).not.toContain('published":true');
    for (const [schema, value] of [['finance-workbench-input', workbench], ['finance-workbench-result', result]] as const) {
      const issues = validateRolePackData(FINANCE_CN_ROLE_PACK.schemas[schema], value);
      expect(issues, `${schema}: ${issues.map((issue) => `${issue.path} ${issue.code}`).join('; ')}`).toEqual([]);
    }
    expect(() => runFinanceEngine({
      operation: 'run', action: 'run-financial-workbench', requestId: 'workbench-mixed', revision: 1,
      workbench, sources: [{ id: 'real-source' }],
    } as never)).toThrow(/不得混入月结来源/);
    expect(() => runFinanceEngine({
      operation: 'run', action: 'run-financial-workbench', requestId: 'workbench-ratio', revision: 1,
      workbench: { calculator: 'ratios', input: {} },
    } as never)).toThrow(/不支持的财管计算器/);
  });
});
