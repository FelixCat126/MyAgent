import { round4 } from './mathUtils';

export interface DiagnosticTestInput {
  testName: string;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
}

export interface DiagnosticTestSummary {
  testName: string;
  total: number;
  sensitivity: number;
  sensitivityCi95: [number, number];
  specificity: number;
  specificityCi95: [number, number];
  ppv: number | null;
  npv: number | null;
  accuracy: number;
  youdenIndex: number;
  positiveLikelihoodRatio: number | null;
  negativeLikelihoodRatio: number | null;
  diagnosticOddsRatio: number | null;
}

function wilsonCi95(successes: number, total: number): [number, number] {
  if (total <= 0) return [0, 0];
  const z = 1.959963984540054;
  const z2 = z * z;
  const p = successes / total;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return [round4(Math.max(0, center - half)), round4(Math.min(1, center + half))];
}

export function evaluateDiagnosticTest(input: DiagnosticTestInput): DiagnosticTestSummary {
  const testName = String(input.testName ?? '').trim();
  if (!testName) throw new Error('诊断试验名称不能为空');
  const { tp, fp, fn, tn } = input;
  for (const [label, v] of [['TP', tp], ['FP', fp], ['FN', fn], ['TN', tn]] as const) {
    if (!Number.isInteger(v) || v < 0) throw new Error(`${testName} 的 ${label} 必须为非负整数`);
  }
  const diseased = tp + fn;
  const healthy = fp + tn;
  const total = diseased + healthy;
  if (diseased === 0 || healthy === 0) {
    throw new Error(`${testName} 患病组（TP+FN）与非患病组（FP+TN）均须大于 0`);
  }

  const sens = tp / diseased;
  const spec = tn / healthy;
  const ppv = tp + fp > 0 ? round4(tp / (tp + fp)) : null;
  const npv = tn + fn > 0 ? round4(tn / (tn + fn)) : null;
  const accuracy = round4((tp + tn) / total);
  const youdenIndex = round4(sens + spec - 1);
  const lrPlus = spec < 1 ? round4(sens / (1 - spec)) : null;
  const lrMinus = spec > 0 ? round4((1 - sens) / spec) : null;
  const dor = fp > 0 && fn > 0 ? round4((tp * tn) / (fp * fn)) : null;

  return {
    testName,
    total,
    sensitivity: round4(sens),
    sensitivityCi95: wilsonCi95(tp, diseased),
    specificity: round4(spec),
    specificityCi95: wilsonCi95(tn, healthy),
    ppv,
    npv,
    accuracy,
    youdenIndex,
    positiveLikelihoodRatio: lrPlus,
    negativeLikelihoodRatio: lrMinus,
    diagnosticOddsRatio: dor,
  };
}
