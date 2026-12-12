import type { LegalIntakeResult, LegalReviewSummary } from '../legalIntake/types';
import type { LegalAuthority, LossScenario } from '../legalPro/types';
import { selectLossScenario } from '../legalPro/calculation';
import { legalLossClaimErrors } from '../legalPro/lossClaim';
import { isLegalAuthorityVerified, legalCurrentReviewIssues, legalReviewSummary } from '../matters/legal';

export interface LegalDeliveryReadiness {
  reviewSummary: LegalReviewSummary;
  unverifiedAuthorities: LegalAuthority[];
  lossErrors: string[];
  selectedLossScenario?: LossScenario;
  readyForFinalDelivery: boolean;
}

/** Recomputes current business readiness instead of trusting a stored summary. */
export function legalDeliveryReadiness(result: LegalIntakeResult): LegalDeliveryReadiness {
  const unverifiedAuthorities = (result.matter?.authorities ?? []).filter((authority) => !isLegalAuthorityVerified(authority));
  const lossErrors = result.matter ? legalLossClaimErrors(result.matter) : ['缺少当前损失案件上下文'];
  const selectedLossScenario = result.matter ? selectLossScenario(result.matter.loss, result.matter.lossClaim?.scenarioId) : undefined;
  const structurallyComplete = Array.isArray(result.matter?.contradictions) && Array.isArray(result.matter?.missingItems)
    && Array.isArray(result.matter?.sources) && Array.isArray(result.pleading?.issues);
  if (!structurallyComplete) {
    const revision = Number.isSafeInteger(result.revision) && Number(result.revision) > 0 ? Number(result.revision) : 1;
    return {
      reviewSummary: {
        revision, total: 1, pendingCount: 0, reviewedCount: 0, rejectedCount: 0,
        reviseRequiredCount: 1, readyForFinalDelivery: false,
      },
      unverifiedAuthorities,
      lossErrors,
      ...(selectedLossScenario ? { selectedLossScenario } : {}),
      readyForFinalDelivery: false,
    };
  }
  const reviewSummary = legalReviewSummary(result, legalCurrentReviewIssues(result));
  return {
    reviewSummary,
    unverifiedAuthorities,
    lossErrors,
    ...(selectedLossScenario ? { selectedLossScenario } : {}),
    readyForFinalDelivery: reviewSummary.readyForFinalDelivery && unverifiedAuthorities.length === 0 && lossErrors.length === 0,
  };
}

export function assertLegalFinalDelivery(result: LegalIntakeResult): LegalDeliveryReadiness {
  const readiness = legalDeliveryReadiness(result);
  if (!readiness.readyForFinalDelivery) {
    const authoritySuffix = readiness.unverifiedAuthorities.length
      ? `；${readiness.unverifiedAuthorities.length} 条法律依据未完成官方精确核验` : '';
    const lossSuffix = readiness.lossErrors.length ? `；${readiness.lossErrors.join('；')}` : '';
    throw new Error(`正式交付需要当前 fingerprint 对应 revision 的律师复核全部完成且不存在必须修订事项${authoritySuffix}${lossSuffix}；请改为明确标识的工作草稿`);
  }
  return readiness;
}
