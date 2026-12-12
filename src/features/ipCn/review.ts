import type {
  IpEvidenceEvent,
  IpReviewDecision,
  PatentClaim,
  TrademarkSign,
} from './types';

export function pendingReview(subjectRevision: number): IpReviewDecision {
  return { status: 'pending', subjectRevision };
}

export function isEffectiveConfirmation(
  decision: IpReviewDecision | undefined,
  subjectRevision: number,
): boolean {
  return decision?.status === 'confirmed' && decision.subjectRevision === subjectRevision;
}

function changed(previous: unknown, patch: object): boolean {
  return Object.entries(patch).some(([key, value]) =>
    JSON.stringify(value) !== JSON.stringify((previous as Record<string, unknown>)[key]));
}

/** Editing a claim always revokes its prior confirmation, even if the new text happens to match. */
export function revisePatentClaim(
  claim: PatentClaim,
  patch: Partial<Pick<PatentClaim, 'text' | 'claimNumber' | 'kind' | 'references' | 'source'>>,
): PatentClaim {
  if (!changed(claim, patch)) return claim;
  const revision = claim.revision + 1;
  return { ...claim, ...patch, revision, confirmation: pendingReview(revision) };
}

export function confirmPatentClaim(
  claim: PatentClaim,
  decision: Omit<IpReviewDecision, 'status' | 'subjectRevision'> = {},
): PatentClaim {
  return {
    ...claim,
    confirmation: { ...decision, status: 'confirmed', subjectRevision: claim.revision },
  };
}

export function reviseEvidenceEvent(
  event: IpEvidenceEvent,
  patch: Partial<Pick<IpEvidenceEvent,
    | 'kind'
    | 'occurredAt'
    | 'capturedAt'
    | 'recordedAt'
    | 'assertionKey'
    | 'description'
    | 'sources'
  >>,
): IpEvidenceEvent {
  if (!changed(event, patch)) return event;
  const revision = event.revision + 1;
  return { ...event, ...patch, revision, review: pendingReview(revision) };
}

export function confirmEvidenceEvent(
  event: IpEvidenceEvent,
  decision: Omit<IpReviewDecision, 'status' | 'subjectRevision'> = {},
): IpEvidenceEvent {
  return {
    ...event,
    review: { ...decision, status: 'confirmed', subjectRevision: event.revision },
  };
}

export function reviseTrademarkSign(
  sign: TrademarkSign,
  patch: Partial<Pick<TrademarkSign, 'text' | 'image' | 'goods' | 'sources'>>,
): TrademarkSign {
  if (!changed(sign, patch)) return sign;
  const revision = sign.revision + 1;
  return { ...sign, ...patch, revision, review: pendingReview(revision) };
}

export function confirmTrademarkSign(
  sign: TrademarkSign,
  decision: Omit<IpReviewDecision, 'status' | 'subjectRevision'> = {},
): TrademarkSign {
  return {
    ...sign,
    review: { ...decision, status: 'confirmed', subjectRevision: sign.revision },
  };
}
