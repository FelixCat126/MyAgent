import { createHash } from 'node:crypto';
import type { LegalMatterContext } from '../legalIntake/types';
import type { CaseResearchProfile } from './types';

export const LEGAL_CONCEPT_PATTERNS: Record<string, RegExp> = {
  'equipment-sale': /设备|机器|生产线/,
  'real-estate': /房屋|不动产|商品房|房地产/,
  loan: /借款|借贷|贷款/,
  lease: /租赁|承租|出租/,
  construction: /建设工程|施工|工程量|签证/,
  agency: /代理|委托合同|居间/,
  quality: /质量|瑕疵|技术标准/,
  acceptance: /验收|检验/,
  'quality-objection': /质量异议|异议期限|提出异议/,
  repair: /维修|修理|修复/,
  'repair-loss': /维修费|修理费|修复费用/,
  delivery: /交付|交货|供货/,
  payment: /付款|支付|货款/,
  invoice: /发票|票据|开票/,
  'actual-payment': /银行回单|转账凭证|实际付款|已付款/,
  termination: /解除合同|解除通知|解除权/,
  'continue-performance': /继续履行/,
  damages: /损失|赔偿/,
  interest: /利息|违约金/,
  'lost-profit': /可得利益|停产损失/,
  jurisdiction: /管辖|仲裁/,
  guarantee: /担保|保证|抵押|质押/,
  'third-party-repair': /第三方维修|维修有限公司/,
};

export function conceptsOf(text: string): string[] {
  return Object.entries(LEGAL_CONCEPT_PATTERNS).filter(([, pattern]) => pattern.test(text)).map(([concept]) => concept);
}

export function buildCaseResearchProfile(matter: LegalMatterContext): CaseResearchProfile {
  const issues = matter.issues.map((issue) => issue.question);
  const claims = matter.issues.flatMap((issue) => issue.paths.filter((path) => path.party === 'claimant').map((path) => path.position));
  const defenses = matter.issues.flatMap((issue) => issue.paths.filter((path) => path.party === 'respondent').map((path) => path.position));
  const facts = matter.facts.map((fact) => fact.text);
  const authorities = matter.authorities.map((authority) => `${authority.law}${authority.article}`);
  const sourceText = [matter.title, matter.contract?.contractType ?? '', ...issues, ...claims, ...defenses, ...facts, ...authorities].join('\n');
  const transactionType = conceptsOf(sourceText).includes('equipment-sale') ? 'equipment-sale' : matter.contract?.contractType ?? 'unknown';
  const fingerprint = createHash('sha256').update(JSON.stringify({ matterId: matter.id, sourceText })).digest('hex');
  return {
    matterId: matter.id,
    fingerprint,
    causeOfAction: matter.causeOfAction,
    transactionType,
    issues,
    claims,
    defenses,
    facts,
    authorities,
    concepts: [...new Set(conceptsOf(sourceText))],
  };
}

export function transactionGroup(profile: Pick<CaseResearchProfile, 'transactionType' | 'concepts'>): string {
  if (profile.transactionType !== 'unknown') return profile.transactionType;
  for (const candidate of ['real-estate', 'loan', 'lease', 'construction', 'agency']) if (profile.concepts.includes(candidate)) return candidate;
  return profile.concepts.includes('equipment-sale') ? 'equipment-sale' : 'unknown';
}
