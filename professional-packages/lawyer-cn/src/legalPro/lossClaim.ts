import type { LegalMatterContext } from '../legalIntake/types';
import { stableStringify } from '../shared/stable';
import { calculateLoss, selectLossScenario } from './calculation';
import type { LegalLossClaimInput, LossResult, LossScenario } from './types';

const SCENARIO_IDS = new Set<LossScenario['id']>(['best', 'expected', 'conservative']);

function arithmeticProjection(loss: LossResult): unknown {
  return { currency: loss.currency, total: loss.total, formula: loss.formula, scenarios: loss.scenarios };
}

/** Validate the claim envelope, then delegate every amount to the existing calculator. */
export function calculateLegalLossClaim(claim: LegalLossClaimInput): LossResult {
  if (!claim || typeof claim !== 'object') throw new Error('lossClaim 必须是完整对象或 null');
  if (!SCENARIO_IDS.has(claim.scenarioId)) throw new Error('lossClaim.scenarioId 必须是 best、expected 或 conservative');
  if (typeof claim.reason !== 'string' || !claim.reason.trim() || claim.reason.trim().length > 500) throw new Error('lossClaim.reason 不能为空且不能超过 500 字');
  if (!claim.input || typeof claim.input !== 'object') throw new Error('lossClaim.input 必须完整提供');
  return calculateLoss(claim.input);
}

/** Recomputed final-delivery checks; never trusts a stored total, scenario or review summary. */
export function legalLossClaimErrors(matter: Pick<LegalMatterContext, 'loss' | 'lossClaim' | 'evidence'>): string[] {
  const errors: string[] = [];
  const claim = matter.lossClaim;
  if (!claim) {
    if (matter.loss && matter.loss.currency !== 'CNY') errors.push('正式交付仅支持 CNY 损失口径');
    return errors;
  }
  if (claim.input?.currency !== 'CNY' || (matter.loss && matter.loss.currency !== 'CNY')) errors.push('正式交付仅支持 CNY 损失口径');
  if (Array.isArray(claim.input?.items)) {
    const known = new Set((matter.evidence ?? []).map((item) => item.id));
    const referenced = new Set(claim.input.items.flatMap((item) => Array.isArray(item?.evidenceIds) ? item.evidenceIds : []));
    for (const id of referenced) if (!known.has(id)) errors.push(`损失项目引用未知 evidenceIds：${id}`);
  }
  let recalculated: LossResult;
  try {
    recalculated = calculateLegalLossClaim(claim);
  } catch (error) {
    errors.push(`损失清单或利息无效：${error instanceof Error ? error.message : String(error)}`);
    return [...new Set(errors)];
  }
  if (!matter.loss) errors.push('缺少与当前 lossClaim 对应的 calculateLoss 结果');
  else if (stableStringify(arithmeticProjection(matter.loss)) !== stableStringify(arithmeticProjection(recalculated))) errors.push('当前损失结果与 lossClaim 不一致，必须重新计算');
  if (!selectLossScenario(recalculated, claim.scenarioId)) errors.push('当前损失情景不存在');
  return [...new Set(errors)];
}
