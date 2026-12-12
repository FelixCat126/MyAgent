import type {
  ElementPleading,
  LegalFieldStatus,
  LegalSourceRef,
  PleadingFieldOverride,
  PleadingFieldOverrideInput,
} from '../legalIntake/types';
import { validatePleading } from './fillPleading';

export const OFFICIAL_PLEADING_FIELD_COUNT = 60;
const FIELD_STATUSES = new Set<LegalFieldStatus>(['filled', 'missing', 'conflict', 'needs-review']);

function boundedText(value: unknown, label: string, maximum: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum) {
    throw new Error(`fieldOverrides ${label}无效`);
  }
  return value.trim();
}

function overrideSourceRefs(value: unknown): LegalSourceRef[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 50) throw new Error('fieldOverrides sourceRefs 必须是最多 50 项的来源数组');
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('fieldOverrides sourceRefs 包含无效来源');
    const ref = item as Partial<LegalSourceRef>;
    const documentId = boundedText(ref.documentId, '来源 documentId', 300);
    const path = boundedText(ref.path, '来源 path', 2000);
    const locator = boundedText(ref.locator, '来源 locator', 1000);
    const excerpt = typeof ref.excerpt === 'string' && ref.excerpt.length <= 10_000 ? ref.excerpt : '';
    if (typeof ref.excerpt !== 'string' || ref.excerpt.length > 10_000) throw new Error('fieldOverrides 来源 excerpt 无效');
    if (ref.url !== undefined && (typeof ref.url !== 'string' || !ref.url.trim() || ref.url.length > 4000)) {
      throw new Error('fieldOverrides 来源 url 无效');
    }
    return { documentId, path, locator, excerpt, ...(ref.url !== undefined ? { url: ref.url.trim() } : {}) };
  });
}

/**
 * Applies only explicit human corrections. The original value and complete audit
 * decision are returned separately; automatic pleading generation remains pure.
 */
export function applyPleadingFieldOverrides(
  pleading: ElementPleading,
  value: readonly PleadingFieldOverrideInput[] | undefined,
): { pleading: ElementPleading; fieldOverrides: PleadingFieldOverride[] } {
  if (value !== undefined && (!Array.isArray(value) || value.length > OFFICIAL_PLEADING_FIELD_COUNT)) {
    throw new Error('fieldOverrides 必须是最多 60 项的数组');
  }
  const requested = value ?? [];
  if (!requested.length) return { pleading, fieldOverrides: [] };
  const fields = pleading.fields.map((field) => ({ ...field, sourceRefs: [...field.sourceRefs] }));
  const byId = new Map(fields.map((field) => [field.id, field]));
  if (fields.length !== OFFICIAL_PLEADING_FIELD_COUNT || byId.size !== OFFICIAL_PLEADING_FIELD_COUNT) {
    throw new Error('官方买卖合同要素式起诉状必须完整注册 60 个唯一字段');
  }
  const seen = new Set<string>();
  const fieldOverrides: PleadingFieldOverride[] = [];
  for (const raw of requested) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('fieldOverrides 包含无效项目');
    const fieldId = boundedText(raw.fieldId, '字段 ID', 200);
    if (seen.has(fieldId)) throw new Error(`fieldOverrides 字段不可重复：${fieldId}`);
    seen.add(fieldId);
    const field = byId.get(fieldId);
    if (!field) throw new Error(`fieldOverrides 字段不存在于官方 60 字段：${fieldId}`);
    const nextValue = boundedText(raw.value, 'value', 20_000);
    const reason = boundedText(raw.reason, 'reason', 500);
    const sourceRefs = overrideSourceRefs(raw.sourceRefs);
    const status = raw.status === undefined ? 'needs-review' : raw.status;
    if (!FIELD_STATUSES.has(status)) throw new Error(`fieldOverrides status 无效：${String(status)}`);
    if (status === 'filled' && !sourceRefs.length && !['procedure', 'signature'].includes(field.section)) {
      throw new Error(`无来源的非 procedure/signature 字段不能标为 filled：${fieldId}`);
    }
    const previousValue = field.value;
    field.value = nextValue;
    field.status = status;
    field.sourceRefs = sourceRefs;
    field.note = `${field.note ? `${field.note}；` : ''}人工覆盖理由：${reason}`;
    fieldOverrides.push({ fieldId, previousValue, value: nextValue, reason, sourceRefs, status });
  }
  const issues = validatePleading(fields, pleading.claimedAmount, pleading.claimedAmount, true);
  return { pleading: { ...pleading, fields, issues }, fieldOverrides };
}
