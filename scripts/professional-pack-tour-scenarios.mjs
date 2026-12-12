import { financeCnTourScenario } from './professional-pack-tour-finance-cn.mjs';
import { ipCnTourScenario } from './professional-pack-tour-ip-cn.mjs';
import { lawyerCnTourScenario } from './professional-pack-tour-lawyer-cn.mjs';
import { taxCnTourScenario } from './professional-pack-tour-tax-cn.mjs';
import { constructionCostCnTourScenario } from './professional-pack-tour-construction-cost-cn.mjs';
import { bidCnTourScenario } from './professional-pack-tour-bid-cn.mjs';
import { complianceCnTourScenario } from './professional-pack-tour-compliance-cn.mjs';
import { insuranceClaimsCnTourScenario } from './professional-pack-tour-insurance-claims-cn.mjs';
import { hrPayrollCnTourScenario } from './professional-pack-tour-hr-payroll-cn.mjs';
import { auditAssuranceCnTourScenario } from './professional-pack-tour-audit-assurance-cn.mjs';
import { forensicAccountingCnTourScenario } from './professional-pack-tour-forensic-accounting-cn.mjs';
import { customsTradeCnTourScenario } from './professional-pack-tour-customs-trade-cn.mjs';

/**
 * Only adapters with real source fixtures and real artifact assertions belong
 * here. Adding a pack ID without an adapter is intentionally not a tour pass.
 */
export const PROFESSIONAL_PACK_TOUR_SCENARIOS = Object.freeze({
  'finance-cn': financeCnTourScenario,
  'ip-cn': ipCnTourScenario,
  'lawyer-cn': lawyerCnTourScenario,
  'tax-cn': taxCnTourScenario,
  'construction-cost-cn': constructionCostCnTourScenario,
  'bid-cn': bidCnTourScenario,
  'compliance-cn': complianceCnTourScenario,
  'insurance-claims-cn': insuranceClaimsCnTourScenario,
  'hr-payroll-cn': hrPayrollCnTourScenario,
  'audit-assurance-cn': auditAssuranceCnTourScenario,
  'forensic-accounting-cn': forensicAccountingCnTourScenario,
  'customs-trade-cn': customsTradeCnTourScenario,
});

export function professionalPackTourScenario(packId) {
  return PROFESSIONAL_PACK_TOUR_SCENARIOS[packId];
}

export function requireProfessionalPackTourScenario(packId) {
  const scenario = professionalPackTourScenario(packId);
  if (!scenario) {
    throw new Error(`职业包 ${packId} 尚未注册真实业务场景适配器；不会伪报业务成果或 tour 成功。请在 scripts/professional-pack-tour-<packId>.mjs 实现后注册。`);
  }
  return scenario;
}

/** New IDs always receive their own entitlement feature, never undefined. */
export function licenseFeaturesForPack(packId) {
  if (packId === 'lawyer-cn') return ['lawyer-cn', 'legal.intake', 'legal.pleading', 'legal.case-law', 'legal.pro'];
  if (typeof packId !== 'string' || !packId) throw new Error('许可证职业包 ID 不能为空');
  return [packId];
}

/** Merge an expanded requirement by ID, retaining one capability declaration. */
export function mergePermissionExpansion(manifest, requirement) {
  if (!requirement?.id || !requirement.permission || !requirement.apiVersion) throw new Error('权限扩大场景缺少完整 capability 声明');
  const expanded = JSON.parse(JSON.stringify(manifest));
  expanded.rolePack.permissions = [...new Set([...expanded.rolePack.permissions, requirement.permission])];
  const index = expanded.capabilities.findIndex((capability) => capability.id === requirement.id);
  if (index < 0) {
    expanded.capabilities.push({ ...requirement, ...(requirement.hosts ? { hosts: [...new Set(requirement.hosts)] } : {}) });
  } else {
    const previous = expanded.capabilities[index];
    const merged = {
      ...previous,
      ...requirement,
      ...(previous.hosts || requirement.hosts ? { hosts: [...new Set([...(previous.hosts ?? []), ...(requirement.hosts ?? [])])] } : {}),
    };
    expanded.capabilities[index] = merged;
  }
  return expanded;
}

/** Tour update fixtures use subsequent minor versions derived from the source Manifest. */
export function nextMinorVersion(version, offset) {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!match || !Number.isSafeInteger(offset) || offset < 1) throw new Error(`无法从 ${version} 派生稳定的 tour 次版本`);
  return `${Number(match[1])}.${Number(match[2]) + offset}.0`;
}
