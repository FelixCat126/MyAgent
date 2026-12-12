import type { IpEvidenceDate, IpEvidenceEvent, IpQaIssue } from './types';

export interface WorkChainDiagnostics {
  totalEvents: number;
  creationEvents: number;
  publicationEvents: number;
  registrationEvents: number;
  transferOrLicenseEvents: number;
  unknownDateRatio: number;
  issues: IpQaIssue[];
}

function isoDatePrefix(raw: IpEvidenceDate | string | undefined): string | undefined {
  if (!raw) return undefined;
  const text = typeof raw === 'string' ? raw : raw.raw;
  if (!text) return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text.trim());
  return match?.[1];
}

export function analyzeWorkOwnershipChain(events: readonly IpEvidenceEvent[]): WorkChainDiagnostics {
  const issues: IpQaIssue[] = [];
  const creations = events.filter((e) => e.kind === 'creation-claim' || e.kind === 'fixation');
  const publications = events.filter((e) => e.kind === 'publication');
  const registrations = events.filter((e) => e.kind === 'registration');
  const transfers = events.filter((e) => e.kind === 'license');

  const unknownDates = events.filter((e) => !isoDatePrefix(e.occurredAt)).length;
  const unknownDateRatio = events.length > 0 ? Math.round((unknownDates / events.length) * 10000) / 10000 : 0;

  if (transfers.length > 0 && creations.length === 0 && registrations.length === 0) {
    issues.push({
      id: 'work-chain:missing-origin',
      code: 'OWNERSHIP_CHAIN_ORIGIN_MISSING',
      severity: 'warning',
      message: '存在转让或授权许可事件，但缺少前置创作完成或著作权登记来源记录，权属链条完整性待核查。',
      relatedIds: transfers.map((e) => e.id),
    });
  }

  const creationDates = creations.map((e) => isoDatePrefix(e.occurredAt)).filter((d): d is string => Boolean(d)).sort();
  const publicationDates = publications.map((e) => isoDatePrefix(e.occurredAt)).filter((d): d is string => Boolean(d)).sort();
  if (creationDates.length > 0 && publicationDates.length > 0 && publicationDates[0] < creationDates[0]) {
    issues.push({
      id: 'work-chain:pub-before-creation',
      code: 'PUBLICATION_BEFORE_CREATION',
      severity: 'error',
      message: `最早发表日期（${publicationDates[0]}）早于最早创作日期（${creationDates[0]}），需人工核对原始证据日期。`,
    });
  }

  return {
    totalEvents: events.length,
    creationEvents: creations.length,
    publicationEvents: publications.length,
    registrationEvents: registrations.length,
    transferOrLicenseEvents: transfers.length,
    unknownDateRatio,
    issues,
  };
}
