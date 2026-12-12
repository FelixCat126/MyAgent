import { add, canonicalNumber, div, internalRateOfReturn, mul, sub, type Numeric } from './financialMath';
import { calculateCvp, type FinanceCvpInput } from './cvp';
import { calculateLeverage, type FinanceLeverageInput } from './leverage';
import { afterTaxDebtCost, calculateWacc, capmEquityCost } from './capitalCost';
import { evaluateInvestment, type FinanceInvestmentInput, type FinanceInvestmentResult } from './investment';
import {
  salesPercentageFinancing, sustainableGrowthRate, valueBond, valueStockConstantGrowth, valueStockZeroGrowth,
  type FinanceBondInput, type FinanceSalesPercentageInput,
} from './valuation';
import type { FinanceManagementInput, FinanceManagementResult } from './financialManagement';
import { boundedFingerprint } from './stable';
import { cloneFinanceJson } from './checkpoint';

export type FinanceWorkbenchCalculator = 'cvp' | 'leverage' | 'capital-cost' | 'investment' | 'valuation';

export interface FinanceWorkbenchSolve {
  output: string;
  target: Numeric;
  parameter: string;
}

export interface FinanceWorkbenchScenario {
  id: string;
  label: string;
  overrides: Record<string, Numeric>;
}

export interface FinanceWorkbenchSensitivity {
  parameter: string;
  values: Numeric[];
  output?: string;
}

export interface FinanceWorkbenchRequest {
  calculator: FinanceWorkbenchCalculator;
  input: FinanceCvpInput | FinanceLeverageInput | NonNullable<FinanceManagementInput['capitalCost']>
    | FinanceInvestmentInput | NonNullable<FinanceManagementInput['valuation']>;
  solve?: FinanceWorkbenchSolve;
  scenarios?: FinanceWorkbenchScenario[];
  sensitivity?: FinanceWorkbenchSensitivity;
}

export interface FinanceWorkbenchTraceSource {
  kind: 'user-parameter';
  path: string;
}

export interface FinanceWorkbenchTraceNode {
  nodeId: string;
  expression: string;
  inputs: Record<string, Numeric>;
  value: Numeric | null;
  scale?: number;
  sourceRefs: FinanceWorkbenchTraceSource[];
}

export interface FinanceWorkbenchSolveResult {
  output: string;
  parameter: string;
  target: Numeric;
  status: 'solved' | 'no-root' | 'non-unique' | 'not-converged' | 'invalid';
  value: Numeric | null;
  verifiedValue: Numeric | null;
  /** 精确回代，或原正向函数舍入后的非零残差候选。 */
  verification?: 'exact' | 'rounded-residual';
  /** verifiedValue - target，保留正向回代的真实舍入残差。 */
  residual?: Numeric;
  expression: string;
  iterations?: number;
  reason?: string;
}

export interface FinanceWorkbenchRow {
  id: string;
  label: string;
  output: string;
  value: Numeric | null;
  delta: Numeric | null;
  inputs: Record<string, Numeric>;
  status: 'ok' | 'invalid';
  reason?: string;
}

export interface FinanceWorkbenchResult {
  schemaVersion: 1;
  /** 宿主请求 ID，仅作报告元数据；fingerprint 不依赖它。 */
  requestId?: string;
  calculator: FinanceWorkbenchCalculator;
  forward: FinanceManagementResult;
  primaryOutput: string;
  primaryValue: Numeric | null;
  solve?: FinanceWorkbenchSolveResult;
  scenarioRows: FinanceWorkbenchRow[];
  sensitivityRows: FinanceWorkbenchRow[];
  trace: FinanceWorkbenchTraceNode[];
  warnings: string[];
  boundary: string;
  fingerprint: string;
}

interface ForwardEvaluation {
  forward: FinanceManagementResult;
  primaryOutput: string;
  primaryValue: Numeric | null;
  trace: FinanceWorkbenchTraceNode[];
  warnings: string[];
}

const BOUNDARY = 'CPA 财管计算仅按用户参数重算并展示公式、口径和中间值；不是已验真材料、法定报表、审计意见、估值结论或投资建议。solved 仅表示候选经过原正向函数回代；residual 非零时不宣称精确命中，连续无穷解返回 non-unique。';
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const UNSAFE = new Set(['__proto__', 'prototype', 'constructor']);

function source(path: string): FinanceWorkbenchTraceSource {
  return { kind: 'user-parameter', path };
}

function node(
  nodeId: string,
  expression: string,
  inputs: Record<string, Numeric>,
  value: Numeric | null,
  scale?: number,
): FinanceWorkbenchTraceNode {
  return {
    nodeId, expression, inputs, value, ...(scale !== undefined ? { scale } : {}),
    sourceRefs: Object.keys(inputs).map(source),
  };
}

function zero(value: Numeric): boolean {
  return canonicalNumber(value) === '0';
}

function negative(value: Numeric): boolean {
  return canonicalNumber(value).startsWith('-');
}

function positive(value: Numeric): boolean {
  return !zero(value) && !negative(value);
}

function getPath(root: unknown, path: string): unknown {
  const segments = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let current = root;
  for (const segment of segments) {
    if (!current || typeof current !== 'object' || Array.isArray(current) && !/^\d+$/.test(segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function setPath(root: unknown, path: string, value: unknown): void {
  const segments = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  if (!segments.length || segments.some((segment) => UNSAFE.has(segment))) throw new Error('参数路径不安全');
  let current = root as Record<string, unknown>;
  for (let index = 0; index < segments.length - 1; index += 1) {
    const next = current[segments[index]];
    if (!next || typeof next !== 'object') throw new Error(`参数路径不存在：${path}`);
    current = next as Record<string, unknown>;
  }
  current[segments.at(-1)!] = value;
}

function numericPaths(value: unknown, prefix = ''): Set<string> {
  const paths = new Set<string>();
  if (typeof value === 'string') paths.add(prefix);
  else if (Array.isArray(value)) {
    value.forEach((item, index) => { for (const path of numericPaths(item, `${prefix}[${index}]`)) paths.add(path); });
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (UNSAFE.has(key) || key === 'label' || key === 'name') continue;
      for (const path of numericPaths(item, prefix ? `${prefix}.${key}` : key)) paths.add(path);
    }
  }
  return paths;
}

function canonicalParameter(value: Numeric): Numeric {
  if (typeof value !== 'string' || value.includes('%')) {
    throw new Error('数值参数必须是字符串；百分比请写成小数（例如 10% 写成 0.10）');
  }
  return canonicalNumber(value);
}

function canonicalInputs(overrides: Record<string, Numeric>): Record<string, Numeric> {
  return Object.fromEntries(Object.entries(overrides).map(([key, value]) => [key, canonicalParameter(value)]));
}

function solveInvalid(request: FinanceWorkbenchSolve, expression: string, reason: string): FinanceWorkbenchSolveResult {
  return {
    output: request.output, parameter: request.parameter, target: request.target,
    status: 'invalid', value: null, verifiedValue: null, expression, reason,
  };
}

function solveCvp(input: FinanceCvpInput, request: FinanceWorkbenchSolve): FinanceWorkbenchSolveResult {
  const expression = 'volume = (targetProfit + fixedCosts) / (unitPrice - unitVariableCost)';
  if (request.output !== 'cvp.profit' || request.parameter !== 'cvp.volume') {
    return solveInvalid(request, expression, 'CVP 仅支持按目标利润反求销量');
  }
  const contribution = sub(input.unitPrice, input.unitVariableCost);
  if (zero(contribution)) return solveInvalid(request, expression, '单位边际贡献为零，不能反求销量');
  const volume = div(add(input.fixedCosts, request.target), contribution, 4);
  const verifiedValue = sub(mul(volume, contribution), input.fixedCosts);
  return {
    output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
    status: 'solved', value: canonicalNumber(volume), verifiedValue: canonicalNumber(verifiedValue), expression,
  };
}

function solveCapm(input: NonNullable<FinanceManagementInput['capitalCost']>, request: FinanceWorkbenchSolve): FinanceWorkbenchSolveResult {
  const expression = 'beta = (targetCost - riskFreeRate) / (marketReturn - riskFreeRate)';
  const capm = input.capm;
  if (request.output !== 'capitalCost.capmEquityCost' || request.parameter !== 'capitalCost.capm.beta' || !capm) {
    return solveInvalid(request, expression, '请提供 CAPM 输入并按目标股权成本反求 beta');
  }
  const spread = sub(capm.marketReturn, capm.riskFreeRate);
  if (zero(spread)) return solveInvalid(request, expression, '市场收益率与无风险利率相同，不能反求 beta');
  const beta = div(sub(request.target, capm.riskFreeRate), spread, 8);
  const verifiedValue = capmEquityCost(capm.riskFreeRate, beta, capm.marketReturn);
  return {
    output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
    status: 'solved', value: canonicalNumber(beta), verifiedValue: canonicalNumber(verifiedValue), expression,
  };
}

function solveWacc(input: NonNullable<FinanceManagementInput['capitalCost']>, request: FinanceWorkbenchSolve): FinanceWorkbenchSolveResult {
  const expression = 'costRate_i = (targetWacc - currentWacc + currentWeightedCost_i) / weight_i';
  const components = input.wacc;
  const match = request.parameter.match(/^capitalCost\.wacc\[(\d+)\]\.costRate$/);
  if (request.output !== 'capitalCost.wacc.wacc' || !match || !components) {
    return solveInvalid(request, expression, 'WACC 仅支持按目标 WACC 反求指定成分 costRate');
  }
  const index = Number(match[1]);
  const component = components[index];
  if (!component) return solveInvalid(request, expression, '指定资本成分不存在');
  const current = calculateWacc(components);
  const currentComponent = current.components[index]!;
  if (zero(currentComponent.weight)) return solveInvalid(request, expression, '资本成分权重为零，不能反求');
  const costRate = div(sub(add(sub(request.target, current.wacc), currentComponent.weightedCost), '0'), currentComponent.weight, 8);
  const next = components.map((item, itemIndex) => itemIndex === index ? { ...item, costRate } : item);
  const verifiedValue = calculateWacc(next).wacc;
  return {
    output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
    status: 'solved', value: canonicalNumber(costRate), verifiedValue: canonicalNumber(verifiedValue), expression,
  };
}

interface LeverageLinearRatio {
  n1: Numeric;
  n0: Numeric;
  d1: Numeric;
  d0: Numeric;
}

function solveLeverageFailure(
  request: FinanceWorkbenchSolve,
  expression: string,
  status: 'no-root' | 'non-unique',
  reason: string,
): FinanceWorkbenchSolveResult {
  return {
    output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
    status, value: null, verifiedValue: null, expression, reason,
  };
}

function solveLeverageRatio(
  input: FinanceLeverageInput,
  request: FinanceWorkbenchSolve,
  parameter: keyof FinanceLeverageInput,
  model: LeverageLinearRatio,
  expression: string,
): FinanceWorkbenchSolveResult {
  const target = canonicalNumber(request.target);
  const a = sub(model.n1, mul(target, model.d1));
  const b = sub(model.n0, mul(target, model.d0));
  if (zero(a) && zero(b)) {
    return solveLeverageFailure(request, expression, 'non-unique', '方程在合法定义域内存在连续无穷解，未任选参数值');
  }
  if (zero(a)) return solveLeverageFailure(request, expression, 'no-root', '解析方程在合法定义域内无解');
  const value = canonicalNumber(div(sub('0', b), a, 8));
  const calculated = calculateLeverage({ ...input, [parameter]: value });
  const verifiedValue = request.output === 'leverage.operatingLeverage' ? calculated.operatingLeverage
    : request.output === 'leverage.financialLeverage' ? calculated.financialLeverage
      : calculated.totalLeverage;
  if (verifiedValue === null) {
    return solveLeverageFailure(request, expression, 'no-root', '唯一候选落在原正向函数的零分母排除点');
  }
  return {
    output: request.output, parameter: request.parameter, target,
    status: 'solved', value, verifiedValue: canonicalNumber(verifiedValue), expression,
  };
}

function solveLeverage(input: FinanceLeverageInput, request: FinanceWorkbenchSolve): FinanceWorkbenchSolveResult {
  const e = input.ebit;
  const f = input.fixedOperatingCosts;
  const i = input.interestExpense;
  if (request.output === 'leverage.operatingLeverage') {
    if (request.parameter === 'leverage.ebit') {
      return solveLeverageRatio(input, request, 'ebit', { n1: '1', n0: f, d1: '1', d0: '0' },
        'ebit = fixedOperatingCosts / (targetDOL - 1)');
    }
    if (request.parameter === 'leverage.fixedOperatingCosts') {
      if (zero(e)) return solveInvalid(request, 'fixedOperatingCosts = ebit × (targetDOL - 1)', '固定 EBIT 为零时，仅修改固定经营成本无法使 DOL 有定义');
      return solveLeverageRatio(input, request, 'fixedOperatingCosts', { n1: '1', n0: e, d1: '0', d0: e },
        'fixedOperatingCosts = ebit × (targetDOL - 1)');
    }
    return solveInvalid(request, 'DOL = (EBIT + fixedOperatingCosts) / EBIT', 'DOL 不支持反求利息费用；请使用公开结果路径和白名单参数');
  }
  if (request.output === 'leverage.financialLeverage') {
    if (request.parameter === 'leverage.ebit') {
      return solveLeverageRatio(input, request, 'ebit', { n1: '1', n0: '0', d1: '1', d0: sub('0', i) },
        'ebit = targetDFL × interestExpense / (targetDFL - 1)');
    }
    if (request.parameter === 'leverage.interestExpense') {
      return solveLeverageRatio(input, request, 'interestExpense', { n1: '0', n0: e, d1: '-1', d0: e },
        'interestExpense = ebit × (targetDFL - 1) / targetDFL');
    }
    return solveInvalid(request, 'DFL = EBIT / (EBIT - interestExpense)', 'DFL 不支持反求固定经营成本；请使用公开结果路径和白名单参数');
  }
  if (request.output === 'leverage.totalLeverage') {
    if (request.parameter === 'leverage.ebit') {
      return solveLeverageRatio(input, request, 'ebit', { n1: '1', n0: f, d1: '1', d0: sub('0', i) },
        'ebit = (targetDTL × interestExpense + fixedOperatingCosts) / (targetDTL - 1)；再按 DOL/DFL 原舍入链回代');
    }
    if (request.parameter === 'leverage.fixedOperatingCosts') {
      if (zero(e) || zero(sub(e, i))) {
        return solveInvalid(request, 'fixedOperatingCosts = targetDTL × (ebit - interestExpense) - ebit',
          '固定 EBIT 或税前利润为零时，仅修改固定经营成本无法使 DTL 有定义');
      }
      return solveLeverageRatio(input, request, 'fixedOperatingCosts', { n1: '1', n0: e, d1: '0', d0: sub(e, i) },
        'fixedOperatingCosts = targetDTL × (ebit - interestExpense) - ebit；再按 DOL/DFL 原舍入链回代');
    }
    if (request.parameter === 'leverage.interestExpense') {
      if (zero(e)) return solveInvalid(request, 'interestExpense = ebit - (ebit + fixedOperatingCosts) / targetDTL', '固定 EBIT 为零时，仅修改利息费用无法使 DTL 有定义');
      return solveLeverageRatio(input, request, 'interestExpense', { n1: '0', n0: add(e, f), d1: '-1', d0: e },
        'interestExpense = ebit - (ebit + fixedOperatingCosts) / targetDTL；再按 DOL/DFL 原舍入链回代');
    }
  }
  return solveInvalid(request, 'DOL/DFL/DTL 仅支持白名单输出与参数', '杠杆反求仅支持 DOL/DFL 对 EBIT 或对应成本，以及 DTL 对 EBIT、固定经营成本、利息费用');
}

function solveStock(input: NonNullable<FinanceManagementInput['valuation']>, request: FinanceWorkbenchSolve): FinanceWorkbenchSolveResult {
  const constant = input.stockConstantGrowth;
  const zeroGrowth = input.stockZeroGrowth;
  if (constant && request.output === 'valuation.stockConstantGrowth' && request.parameter === 'valuation.stockConstantGrowth.requiredReturn') {
    const expression = 'requiredReturn = nextDividend / targetValue + growthRate';
    if (!positive(request.target)) return solveInvalid(request, expression, '目标股票价值必须为正');
    const requiredReturn = add(div(constant.nextDividend, request.target, 8), constant.growthRate);
    const verifiedValue = valueStockConstantGrowth(constant.nextDividend, requiredReturn, constant.growthRate);
    return {
      output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
      status: 'solved', value: canonicalNumber(requiredReturn), verifiedValue: canonicalNumber(verifiedValue), expression,
    };
  }
  if (zeroGrowth && request.output === 'valuation.stockZeroGrowth' && request.parameter === 'valuation.stockZeroGrowth.requiredReturn') {
    const expression = 'requiredReturn = dividend / targetValue';
    if (!positive(request.target)) return solveInvalid(request, expression, '目标股票价值必须为正');
    const requiredReturn = div(zeroGrowth.dividend, request.target, 8);
    const verifiedValue = valueStockZeroGrowth(zeroGrowth.dividend, requiredReturn);
    return {
      output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
      status: 'solved', value: canonicalNumber(requiredReturn), verifiedValue: canonicalNumber(verifiedValue), expression,
    };
  }
  return solveInvalid(request, 'requiredReturn = dividend / targetValue + growthRate', '股票仅支持按目标价值反求必要收益率');
}

function solveInvestment(input: FinanceInvestmentInput, request: FinanceWorkbenchSolve): FinanceWorkbenchSolveResult {
  const expression = 'NPV(rate) = targetNPV，等价于调整 time-0 现金流后求 IRR';
  if (request.output !== 'investment.npv' || request.parameter !== 'investment.discountRate') {
    return solveInvalid(request, expression, '投资仅支持按目标 NPV 反求折现率');
  }
  const cashflows = [...input.cashflows];
  cashflows[0] = sub(cashflows[0], request.target);
  const solved = internalRateOfReturn(cashflows);
  if (!solved.converged || solved.rate === null) {
    return {
      output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
      status: solved.reason?.includes('No sign change') || solved.reason?.includes('positive') ? 'no-root' : 'not-converged',
      value: null, verifiedValue: null, expression, iterations: solved.iterations, reason: solved.reason,
    };
  }
  const verifiedValue = (evaluateInvestment({ ...input, discountRate: solved.rate }).npv);
  return {
    output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
    status: 'solved', value: solved.rate, verifiedValue: canonicalNumber(verifiedValue), expression, iterations: solved.iterations,
  };
}

function solveBond(input: NonNullable<FinanceManagementInput['valuation']>, request: FinanceWorkbenchSolve): FinanceWorkbenchSolveResult {
  const expression = 'targetPrice = 各期票息与到期面值按 yieldRate 折现，调整后现金流用 IRR 求根';
  const bond = input.bond;
  if (!bond || request.output !== 'valuation.bond.value' || request.parameter !== 'valuation.bond.yieldRate') {
    return solveInvalid(request, expression, '债券仅支持按目标价值反求到期收益率');
  }
  if (!positive(request.target)) return solveInvalid(request, expression, '目标债券价值必须为正');
  const coupon = mul(bond.faceValue, bond.couponRate);
  const cashflows = [`-${request.target}`];
  for (let year = 1; year <= bond.yearsToMaturity; year += 1) {
    cashflows.push(year === bond.yearsToMaturity ? add(coupon, bond.faceValue) : coupon);
  }
  const solved = internalRateOfReturn(cashflows);
  if (!solved.converged || solved.rate === null) {
    return {
      output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
      status: solved.reason?.includes('No sign change') || solved.reason?.includes('positive') ? 'no-root' : 'not-converged',
      value: null, verifiedValue: null, expression, iterations: solved.iterations, reason: solved.reason,
    };
  }
  const verifiedValue = valueBond({ ...bond, yieldRate: solved.rate }).value;
  return {
    output: request.output, parameter: request.parameter, target: canonicalNumber(request.target),
    status: 'solved', value: solved.rate, verifiedValue: canonicalNumber(verifiedValue), expression, iterations: solved.iterations,
  };
}

function evaluateForward(request: FinanceWorkbenchRequest): ForwardEvaluation {
  const { calculator } = request;
  if (calculator === 'cvp') {
    const cvpInput = request.input as FinanceCvpInput;
    const calculated = calculateCvp(cvpInput);
    const contribution = sub(cvpInput.unitPrice, cvpInput.unitVariableCost);
    const profit = sub(mul(cvpInput.volume, contribution), cvpInput.fixedCosts);
    const forward = { cvp: { ...calculated, profit: canonicalNumber(profit) } } as FinanceManagementResult;
    const trace = [
      node('cvp.contribution', 'unitPrice - unitVariableCost', { 'cvp.unitPrice': cvpInput.unitPrice, 'cvp.unitVariableCost': cvpInput.unitVariableCost }, contribution),
      node('cvp.breakEven', 'fixedCosts / contributionPerUnit', { 'cvp.fixedCosts': cvpInput.fixedCosts, 'cvp.contributionPerUnit': contribution }, calculated.breakEvenUnits, 4),
      node('cvp.targetProfitUnits', '(fixedCosts + targetProfit) / contributionPerUnit', {
        'cvp.fixedCosts': cvpInput.fixedCosts, 'cvp.targetProfit': cvpInput.targetProfit ?? '', 'cvp.contributionPerUnit': contribution,
      }, calculated.targetProfitUnits, 4),
      node('cvp.profit', 'volume × contributionPerUnit - fixedCosts', {
        'cvp.volume': cvpInput.volume, 'cvp.contributionPerUnit': contribution, 'cvp.fixedCosts': cvpInput.fixedCosts,
      }, canonicalNumber(profit)),
    ];
    const primaryOutput = cvpInput.targetProfit !== undefined ? 'cvp.targetProfitUnits' : 'cvp.breakEvenUnits';
    return { forward, primaryOutput, primaryValue: getPath(forward, primaryOutput) as Numeric | null, trace, warnings: [...calculated.notes] };
  }
  if (calculator === 'leverage') {
    const leverageInput = request.input as FinanceLeverageInput;
    const calculated = calculateLeverage(leverageInput);
    const forward = { leverage: calculated } as FinanceManagementResult;
    const trace = [
      node('leverage.dol', '(EBIT + fixedOperatingCosts) / EBIT', {
        'leverage.ebit': leverageInput.ebit, 'leverage.fixedOperatingCosts': leverageInput.fixedOperatingCosts,
      }, calculated.operatingLeverage, 6),
      node('leverage.dfl', 'EBIT / (EBIT - interestExpense)', {
        'leverage.ebit': leverageInput.ebit, 'leverage.interestExpense': leverageInput.interestExpense,
      }, calculated.financialLeverage, 6),
      node('leverage.dtl', 'DOL × DFL', {
        'leverage.dol': calculated.operatingLeverage ?? '', 'leverage.dfl': calculated.financialLeverage ?? '',
      }, calculated.totalLeverage, 6),
    ];
    return { forward, primaryOutput: 'leverage.totalLeverage', primaryValue: calculated.totalLeverage, trace, warnings: [...calculated.notes] };
  }
  if (calculator === 'capital-cost') {
    const capitalInput = request.input as NonNullable<FinanceManagementInput['capitalCost']>;
    const calculated: NonNullable<FinanceManagementResult['capitalCost']> = {};
    const trace: FinanceWorkbenchTraceNode[] = [];
    if (capitalInput.afterTaxDebt) {
      calculated.afterTaxDebtCost = afterTaxDebtCost(capitalInput.afterTaxDebt.preTaxRate, capitalInput.afterTaxDebt.taxRate);
      trace.push(node('capitalCost.afterTaxDebt', 'preTaxRate × (1 - taxRate)', {
        'capitalCost.afterTaxDebt.preTaxRate': capitalInput.afterTaxDebt.preTaxRate,
        'capitalCost.afterTaxDebt.taxRate': capitalInput.afterTaxDebt.taxRate,
      }, calculated.afterTaxDebtCost));
    }
    if (capitalInput.capm) {
      calculated.capmEquityCost = capmEquityCost(capitalInput.capm.riskFreeRate, capitalInput.capm.beta, capitalInput.capm.marketReturn);
      trace.push(node('capitalCost.capm', 'riskFreeRate + beta × (marketReturn - riskFreeRate)', {
        'capitalCost.capm.riskFreeRate': capitalInput.capm.riskFreeRate,
        'capitalCost.capm.beta': capitalInput.capm.beta,
        'capitalCost.capm.marketReturn': capitalInput.capm.marketReturn,
      }, calculated.capmEquityCost));
    }
    if (capitalInput.wacc) {
      calculated.wacc = calculateWacc(capitalInput.wacc);
      trace.push(node('capitalCost.wacc', 'Σ(weight_i × costRate_i)', Object.fromEntries(capitalInput.wacc.map((item, index) => [`capitalCost.wacc[${index}].costRate`, item.costRate])), calculated.wacc.wacc));
    }
    const primaryOutput = calculated.wacc ? 'capitalCost.wacc.wacc' : calculated.capmEquityCost !== undefined ? 'capitalCost.capmEquityCost' : 'capitalCost.afterTaxDebtCost';
    return { forward: { capitalCost: calculated }, primaryOutput, primaryValue: getPath({ capitalCost: calculated }, primaryOutput) as Numeric | null, trace, warnings: [] };
  }
  if (calculator === 'investment') {
    const investmentInput = request.input as FinanceInvestmentInput;
    const calculated: FinanceInvestmentResult = evaluateInvestment(investmentInput);
    const trace = [
      node('investment.npv', 'Σ cashflow_i / (1 + discountRate)^i', {
        'investment.discountRate': investmentInput.discountRate,
        ...Object.fromEntries(investmentInput.cashflows.map((flow, index) => [`investment.cashflows[${index}]`, flow])),
      }, calculated.npv, 2),
      node('investment.irr', 'NPV(rate) = 0 的迭代求根', {
        ...Object.fromEntries(investmentInput.cashflows.map((flow, index) => [`investment.cashflows[${index}]`, flow])),
      }, calculated.irr, 10),
    ];
    return { forward: { investment: calculated }, primaryOutput: 'investment.npv', primaryValue: calculated.npv, trace, warnings: [] };
  }
  if (calculator === 'valuation') {
    const valuationInput = request.input as NonNullable<FinanceManagementInput['valuation']>;
    const calculated: NonNullable<FinanceManagementResult['valuation']> = {};
    const trace: FinanceWorkbenchTraceNode[] = [];
    if (valuationInput.bond) {
      const bond: FinanceBondInput = valuationInput.bond;
      calculated.bond = valueBond(bond);
      trace.push(node('valuation.bond.value', 'coupon annuity PV + faceValue PV', {
        'valuation.bond.faceValue': bond.faceValue, 'valuation.bond.couponRate': bond.couponRate, 'valuation.bond.yieldRate': bond.yieldRate,
      }, calculated.bond.value));
    }
    if (valuationInput.stockZeroGrowth) {
      const stock = valuationInput.stockZeroGrowth;
      calculated.stockZeroGrowth = valueStockZeroGrowth(stock.dividend, stock.requiredReturn);
      trace.push(node('valuation.stockZeroGrowth', 'dividend / requiredReturn', {
        'valuation.stockZeroGrowth.dividend': stock.dividend, 'valuation.stockZeroGrowth.requiredReturn': stock.requiredReturn,
      }, calculated.stockZeroGrowth, 4));
    }
    if (valuationInput.stockConstantGrowth) {
      const stock = valuationInput.stockConstantGrowth;
      calculated.stockConstantGrowth = valueStockConstantGrowth(stock.nextDividend, stock.requiredReturn, stock.growthRate);
      trace.push(node('valuation.stockConstantGrowth', 'nextDividend / (requiredReturn - growthRate)', {
        'valuation.stockConstantGrowth.nextDividend': stock.nextDividend,
        'valuation.stockConstantGrowth.requiredReturn': stock.requiredReturn,
        'valuation.stockConstantGrowth.growthRate': stock.growthRate,
      }, calculated.stockConstantGrowth, 4));
    }
    if (valuationInput.salesPercentage) {
      const sales: FinanceSalesPercentageInput = valuationInput.salesPercentage;
      calculated.salesPercentage = salesPercentageFinancing(sales);
      trace.push(node('valuation.salesPercentage.externalFinancingNeed', 'assetIncrease - spontaneousLiabIncrease - retainedEarningsIncrease', {
        'valuation.salesPercentage.currentSales': sales.currentSales, 'valuation.salesPercentage.nextSales': sales.nextSales,
      }, calculated.salesPercentage.externalFinancingNeed));
    }
    if (valuationInput.sustainableGrowth) {
      const growth = valuationInput.sustainableGrowth;
      calculated.sustainableGrowthRate = sustainableGrowthRate(growth.roe, growth.retentionRatio);
      trace.push(node('valuation.sustainableGrowthRate', '(ROE × retentionRatio) / (1 - ROE × retentionRatio)', {
        'valuation.sustainableGrowth.roe': growth.roe, 'valuation.sustainableGrowth.retentionRatio': growth.retentionRatio,
      }, calculated.sustainableGrowthRate, 6));
    }
    const primaryOutput = calculated.bond ? 'valuation.bond.value'
      : calculated.stockConstantGrowth !== undefined ? 'valuation.stockConstantGrowth'
        : calculated.stockZeroGrowth !== undefined ? 'valuation.stockZeroGrowth'
          : calculated.salesPercentage ? 'valuation.salesPercentage.externalFinancingNeed' : 'valuation.sustainableGrowthRate';
    return { forward: { valuation: calculated }, primaryOutput, primaryValue: getPath({ valuation: calculated }, primaryOutput) as Numeric | null, trace, warnings: [] };
  }
  throw new Error(`不支持的财管计算器：${String(calculator)}`);
}

function calculatorInputPrefix(calculator: FinanceWorkbenchCalculator): string {
  switch (calculator) {
    case 'capital-cost': return 'capitalCost';
    default: return calculator;
  }
}

function applyOverrides(request: FinanceWorkbenchRequest, overrides: Record<string, Numeric>): FinanceWorkbenchRequest {
  const prefix = calculatorInputPrefix(request.calculator);
  const allowed = new Set([...numericPaths(request.input)].map((path) => `${prefix}.${path}`));
  const next = cloneFinanceJson(request);
  for (const [path, value] of Object.entries(overrides)) {
    if (!allowed.has(path)) throw new Error(`不允许修改未声明或非数值参数：${path}`);
    setPath(next.input, path.slice(prefix.length + 1), canonicalParameter(value));
  }
  return next;
}

function rowFrom(
  id: string,
  label: string,
  output: string,
  request: FinanceWorkbenchRequest,
  inputs: Record<string, Numeric>,
  baseValue: Numeric | null,
): FinanceWorkbenchRow {
  try {
    const evaluated = evaluateForward(request);
    const value = getPath(evaluated.forward, output) as Numeric | null;
    return {
      id, label, output, value, delta: value !== null && baseValue !== null ? sub(value, baseValue) : null,
      inputs, status: 'ok',
    };
  } catch (error) {
    return { id, label, output, value: null, delta: null, inputs, status: 'invalid', reason: error instanceof Error ? error.message : String(error) };
  }
}

export function calculateFinanceWorkbench(request: FinanceWorkbenchRequest): FinanceWorkbenchResult {
  if (!request || typeof request !== 'object') throw new Error('财管工作台请求必须是对象');
  for (const path of numericPaths(request.input)) canonicalParameter(getPath(request.input, path) as Numeric);
  const forwardEvaluation = evaluateForward(request);
  const result: Omit<FinanceWorkbenchResult, 'fingerprint'> = {
    schemaVersion: 1,
    calculator: request.calculator,
    forward: forwardEvaluation.forward,
    primaryOutput: forwardEvaluation.primaryOutput,
    primaryValue: forwardEvaluation.primaryValue,
    scenarioRows: [],
    sensitivityRows: [],
    trace: forwardEvaluation.trace,
    warnings: [...new Set(forwardEvaluation.warnings)],
    boundary: BOUNDARY,
  };
  if (request.solve) {
    const solve = request.solve;
    canonicalParameter(solve.target);
    switch (request.calculator) {
      case 'cvp': result.solve = solveCvp(request.input as FinanceCvpInput, solve); break;
      case 'capital-cost':
        result.solve = solve.output === 'capitalCost.capmEquityCost'
          ? solveCapm(request.input as NonNullable<FinanceManagementInput['capitalCost']>, solve)
          : solveWacc(request.input as NonNullable<FinanceManagementInput['capitalCost']>, solve);
        break;
      case 'leverage': result.solve = solveLeverage(request.input as FinanceLeverageInput, solve); break;
      case 'investment': result.solve = solveInvestment(request.input as FinanceInvestmentInput, solve); break;
      case 'valuation':
        result.solve = solve.output === 'valuation.bond.value'
          ? solveBond(request.input as NonNullable<FinanceManagementInput['valuation']>, solve)
          : solveStock(request.input as NonNullable<FinanceManagementInput['valuation']>, solve);
        break;
      default: result.solve = solveInvalid(solve, '不支持', '杠杆暂不支持反求，请使用正向计算、情景或敏感性');
    }
    if (result.solve.status === 'solved' && result.solve.verifiedValue !== null) {
      result.solve.residual = canonicalNumber(sub(result.solve.verifiedValue, solve.target));
      result.solve.verification = zero(result.solve.residual) ? 'exact' : 'rounded-residual';
    }
  }
  for (const scenario of request.scenarios ?? []) {
    if (!ID.test(scenario.id) || !scenario.label?.trim() || !scenario.overrides || typeof scenario.overrides !== 'object') {
      throw new Error('情景必须包含有效 id、label 和 overrides');
    }
    const overridden = applyOverrides(request, scenario.overrides);
    result.scenarioRows.push(rowFrom(scenario.id, scenario.label.trim(), forwardEvaluation.primaryOutput, overridden,
      canonicalInputs(scenario.overrides), forwardEvaluation.primaryValue));
  }
  if (request.sensitivity) {
    const sensitivity = request.sensitivity;
    if (!Array.isArray(sensitivity.values) || !sensitivity.values.length || sensitivity.values.length > 128) {
      throw new Error('敏感性分析必须提供 1–128 个显式数值');
    }
    const output = sensitivity.output ?? forwardEvaluation.primaryOutput;
    const baseValue = getPath(forwardEvaluation.forward, output) as Numeric | null;
    sensitivity.values.forEach((value, index) => {
      const overridden = applyOverrides(request, { [sensitivity.parameter]: value });
      result.sensitivityRows.push(rowFrom(`sensitivity-${index + 1}`, `参数 ${index + 1}`, output, overridden,
        { [sensitivity.parameter]: canonicalParameter(value) }, baseValue));
    });
  }
  return { ...result, fingerprint: boundedFingerprint(result, 'finance-workbench-v1') };
}
