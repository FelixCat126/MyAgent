import type {
  JsonSchema,
  RolePackCheckIssue,
  RolePackCheckOutput,
  RolePackEvalCase,
  RolePackEvalResult,
  RolePackManifest,
  RolePackTestResult,
} from './types';
import { isAbsoluteUri, parseAbsoluteUrl } from '../shared/url';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function issue(code: string, path: string, message: string): RolePackCheckIssue {
  return { code, path, message };
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (isRecord(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'undefined';
}

function same(left: unknown, right: unknown): boolean {
  return stable(left) === stable(right);
}

function typeMatches(type: string, value: unknown): boolean {
  switch (type) {
    case 'object': return isRecord(value);
    case 'array': return Array.isArray(value);
    case 'string': return typeof value === 'string';
    case 'number': return typeof value === 'number' && Number.isFinite(value);
    case 'integer': return typeof value === 'number' && Number.isInteger(value);
    case 'boolean': return typeof value === 'boolean';
    case 'null': return value === null;
    default: return false;
  }
}

function validDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return date.getUTCFullYear() === Number(match[1]) && date.getUTCMonth() + 1 === Number(match[2]) && date.getUTCDate() === Number(match[3]);
}

/** Small deterministic JSON Schema subset used by role-pack evals. */
export function validateRolePackData(schema: JsonSchema, value: unknown, path = '$'): RolePackCheckIssue[] {
  const issues: RolePackCheckIssue[] = [];
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type.map(String) : [String(schema.type)];
    if (!types.some((type) => typeMatches(type, value))) {
      issues.push(issue('type', path, `应为 ${types.join(' 或 ')} 类型`));
      return issues;
    }
  }
  if (schema.const !== undefined && !same(value, schema.const)) issues.push(issue('const', path, '与固定值不一致'));
  if (Array.isArray(schema.enum) && !schema.enum.some((candidate) => same(value, candidate))) issues.push(issue('enum', path, '不在允许值范围内'));

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) issues.push(issue('min-length', path, `至少 ${schema.minLength} 个字符`));
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) issues.push(issue('max-length', path, `最多 ${schema.maxLength} 个字符`));
    if (typeof schema.pattern === 'string') {
      try {
        if (schema.pattern.length <= 256 && value.length <= 10_000 && !new RegExp(schema.pattern, 'u').test(value)) issues.push(issue('pattern', path, '格式不匹配'));
      } catch { issues.push(issue('pattern', path, 'schema 正则无效')); }
    }
    if (schema.format === 'date' && !validDate(value)) issues.push(issue('format', path, '必须是有效 YYYY-MM-DD 日期'));
    if (schema.format === 'date-time' && !Number.isFinite(Date.parse(value))) issues.push(issue('format', path, '必须是有效日期时间'));
    if (schema.format === 'uri') {
      if (!isAbsoluteUri(value)) issues.push(issue('format', path, '必须是有效 URI'));
    }
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) issues.push(issue('minimum', path, `不得小于 ${schema.minimum}`));
    if (typeof schema.maximum === 'number' && value > schema.maximum) issues.push(issue('maximum', path, `不得大于 ${schema.maximum}`));
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) issues.push(issue('min-items', path, `至少 ${schema.minItems} 项`));
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) issues.push(issue('max-items', path, `最多 ${schema.maxItems} 项`));
    if (schema.uniqueItems === true && new Set(value.map(stable)).size !== value.length) issues.push(issue('unique-items', path, '数组项不能重复'));
    if (isRecord(schema.items)) value.forEach((item, index) => issues.push(...validateRolePackData(schema.items as JsonSchema, item, `${path}[${index}]`)));
  }
  if (isRecord(value)) {
    const properties = isRecord(schema.properties) ? schema.properties : {};
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (typeof key === 'string' && !Object.prototype.hasOwnProperty.call(value, key)) issues.push(issue('required', `${path}.${key}`, '缺少必填字段'));
      }
    }
    for (const [key, childSchema] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(value, key) && isRecord(childSchema)) issues.push(...validateRolePackData(childSchema as JsonSchema, value[key], `${path}.${key}`));
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) if (!Object.prototype.hasOwnProperty.call(properties, key)) issues.push(issue('additional-property', `${path}.${key}`, '存在未定义字段'));
    }
  }
  return issues;
}

function schemaCheck(schema: JsonSchema, input: unknown): RolePackCheckOutput {
  const issues = validateRolePackData(schema, input);
  return { passed: !issues.length, output: { valid: !issues.length }, issues };
}

function valueAtPath(input: unknown, path: string): unknown {
  let current = input;
  for (const segment of path.split('.')) {
    if (!isRecord(current) && !Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function requiredFieldsCheck(fields: readonly string[], input: unknown): RolePackCheckOutput {
  const fieldsPresent = Object.fromEntries(fields.map((path) => {
    const value = valueAtPath(input, path);
    return [path, value !== undefined && value !== null && value !== ''];
  }));
  const issues = fields.filter((path) => !fieldsPresent[path]).map((path) => issue('required', `$.${path}`, '缺少必需内容'));
  return { passed: !issues.length, output: { fields: fieldsPresent }, issues };
}

function evidenceCheck(input: unknown): RolePackCheckOutput {
  const issues: RolePackCheckIssue[] = [];
  const evidence = isRecord(input) && Array.isArray(input.evidence) ? input.evidence : [];
  if (!evidence.length) issues.push(issue('missing-evidence', '$.evidence', '至少提供一项证据'));
  const ids = new Set<string>();
  let verifiedCount = 0;
  evidence.forEach((item, index) => {
    const path = `$.evidence[${index}]`;
    if (!isRecord(item)) { issues.push(issue('invalid-evidence', path, '证据必须是对象')); return; }
    if (typeof item.id !== 'string' || !item.id.trim()) issues.push(issue('missing-id', `${path}.id`, '证据缺少 ID'));
    else if (ids.has(item.id)) issues.push(issue('duplicate-evidence', `${path}.id`, '证据 ID 重复'));
    else ids.add(item.id);
    const source = isRecord(item.source) ? item.source : undefined;
    if (!source || typeof source.path !== 'string' || !source.path.trim() || typeof source.excerpt !== 'string' || !source.excerpt.trim()) {
      issues.push(issue('missing-source', `${path}.source`, '证据必须保留来源路径和原文摘录'));
    }
    if (item.verified !== true) issues.push(issue('unverified', `${path}.verified`, '证据尚未对照原文人工复核'));
    else verifiedCount += 1;
  });
  return {
    passed: !issues.length,
    output: { evidenceCount: evidence.length, verifiedCount, sourceValidation: 'structure-only' },
    issues,
  };
}

function officialLegalSource(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const url = parseAbsoluteUrl(value);
  return url?.protocol === 'https:' && (url.hostname === 'gov.cn' || url.hostname.endsWith('.gov.cn'));
}

/** Checks citation completeness and official source shape; it never claims to verify law online. */
function legalCitationCheck(input: unknown): RolePackCheckOutput {
  const issues: RolePackCheckIssue[] = [];
  const citations = isRecord(input) && Array.isArray(input.citations) ? input.citations : [];
  const asOf = isRecord(input) && typeof input.asOf === 'string' ? input.asOf : undefined;
  if (!citations.length) issues.push(issue('missing-citation', '$.citations', '至少提供一条法条引用'));
  let officialSourceCount = 0;
  citations.forEach((citation, index) => {
    const path = `$.citations[${index}]`;
    if (!isRecord(citation)) { issues.push(issue('invalid-citation', path, '法条引用必须是对象')); return; }
    for (const field of ['law', 'article', 'quotedText'] as const) {
      if (typeof citation[field] !== 'string' || !String(citation[field]).trim()) issues.push(issue(`missing-${field}`, `${path}.${field}`, '法条名称、条号和引用原文不能为空'));
    }
    if (!officialLegalSource(citation.sourceUri)) issues.push(issue('unofficial-source', `${path}.sourceUri`, '法条来源必须是有效的政府 HTTPS 地址，并需人工核对原文'));
    else officialSourceCount += 1;
    if (typeof citation.effectiveDate !== 'string' || !validDate(citation.effectiveDate)) issues.push(issue('missing-effective-date', `${path}.effectiveDate`, '必须提供有效施行日期'));
    else if (asOf && validDate(asOf) && citation.effectiveDate > asOf) issues.push(issue('not-yet-effective', `${path}.effectiveDate`, '法条在评估日期尚未施行'));
    if (citation.repealed === true) issues.push(issue('repealed-authority', `${path}.repealed`, '引用已标记失效，不能作为现行法依据'));
  });
  return {
    passed: !issues.length,
    output: { citationCount: citations.length, officialSourceCount, verification: 'offline-structure-only' },
    issues,
  };
}

function money(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function lossCalculationCheck(input: unknown): RolePackCheckOutput {
  const issues: RolePackCheckIssue[] = [];
  const items = isRecord(input) && Array.isArray(input.items) ? input.items : [];
  const currency = isRecord(input) && typeof input.currency === 'string' && input.currency.trim() ? input.currency : 'CNY';
  if (!items.length) issues.push(issue('missing-loss-items', '$.items', '至少提供一项损失或扣减项目'));
  const positiveKinds = new Set(['direct-loss', 'lost-profit', 'reasonable-expense']);
  const negativeKinds = new Set(['avoided-cost', 'mitigation-recovery', 'other-recovery']);
  const lines: Array<{ id: string; amount: number; signedAmount: number; explanation: string }> = [];
  let total = 0;
  items.forEach((item, index) => {
    const path = `$.items[${index}]`;
    if (!isRecord(item)) { issues.push(issue('invalid-loss-item', path, '损失项目必须是对象')); return; }
    const id = typeof item.id === 'string' && item.id.trim() ? item.id : `item-${index + 1}`;
    const kind = typeof item.kind === 'string' ? item.kind : '';
    const sign = positiveKinds.has(kind) ? 1 : negativeKinds.has(kind) ? -1 : 0;
    if (!sign) issues.push(issue('invalid-loss-kind', `${path}.kind`, '损失类型不受支持'));
    if (typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount < 0) {
      issues.push(issue('invalid-amount', `${path}.amount`, '金额必须是非负有限数字'));
      return;
    }
    if (!Array.isArray(item.evidenceIds) || !item.evidenceIds.length || item.evidenceIds.some((idValue) => typeof idValue !== 'string' || !idValue.trim())) {
      issues.push(issue('unsupported-amount', `${path}.evidenceIds`, '每项损失或扣减都必须关联证据'));
    }
    const explanation = typeof item.explanation === 'string' ? item.explanation.trim() : '';
    if (!explanation) issues.push(issue('missing-explanation', `${path}.explanation`, '每项金额都必须说明计算依据'));
    const signedAmount = money(item.amount * sign);
    total += signedAmount;
    lines.push({ id, amount: money(item.amount), signedAmount, explanation });
  });
  total = money(total);
  const explanation = `损失合计 = 直接损失 + 可得利益 + 合理维权费用 - 避免的费用 - 减损/其他回收 = ${total} ${currency}。各项目须有证据并说明依据；利息、税费、责任比例与诉讼时效不自动推定，应另行核查。`;
  return {
    passed: !issues.length,
    output: { total, currency, lines, explanation, calculation: 'itemized-deterministic' },
    issues,
  };
}

export function runRolePackCheck(manifest: RolePackManifest, checkId: string, input: unknown): RolePackCheckOutput {
  const check = manifest.checks.find((candidate) => candidate.id === checkId);
  if (!check) return { passed: false, output: {}, issues: [issue('check-not-found', '$.checkId', `检查不存在：${checkId}`)] };
  switch (check.kind) {
    case 'json-schema': return schemaCheck(manifest.schemas[check.schemaRef], input);
    case 'required-fields': return requiredFieldsCheck(check.fields, input);
    case 'evidence': return evidenceCheck(input);
    case 'legal-citation': return legalCitationCheck(input);
    case 'loss-calculation': return lossCalculationCheck(input);
  }
}

function subset(actual: unknown, expected: unknown): boolean {
  if (isRecord(expected)) {
    if (!isRecord(actual)) return false;
    return Object.entries(expected).every(([key, value]) => Object.prototype.hasOwnProperty.call(actual, key) && subset(actual[key], value));
  }
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((value, index) => subset(actual[index], value));
  }
  return same(actual, expected);
}

export function runRolePackEvalCase(manifest: RolePackManifest, evalCase: RolePackEvalCase): RolePackEvalResult {
  const actual = runRolePackCheck(manifest, evalCase.checkId, evalCase.input);
  const failures: string[] = [];
  if (actual.passed !== evalCase.expected.passed) failures.push(`检查通过状态应为 ${evalCase.expected.passed}，实际为 ${actual.passed}`);
  if (evalCase.expected.issueCodes) {
    const expectedCodes = [...evalCase.expected.issueCodes].sort();
    const actualCodes = actual.issues.map((item) => item.code).sort();
    if (!same(actualCodes, expectedCodes)) failures.push(`问题代码应为 [${expectedCodes.join(', ')}]，实际为 [${actualCodes.join(', ')}]`);
  }
  if (Object.prototype.hasOwnProperty.call(evalCase.expected, 'output') && !subset(actual.output, evalCase.expected.output)) {
    failures.push(`检查输出不匹配：${JSON.stringify(actual.output)}`);
  }
  return {
    caseId: evalCase.id,
    name: evalCase.name,
    checkId: evalCase.checkId,
    passed: !failures.length,
    detail: failures.length ? failures.join('；') : '符合预期',
    actual,
  };
}

/** Runs only built-in deterministic check kinds; package JSON is never evaluated as code. */
export function runRolePackTests(manifest: RolePackManifest, testedAt = 0): RolePackTestResult {
  const cases = manifest.evalCases.map((evalCase) => runRolePackEvalCase(manifest, evalCase));
  const passedCount = cases.filter((item) => item.passed).length;
  return {
    rolePackId: manifest.id,
    version: manifest.version,
    passed: passedCount === cases.length,
    total: cases.length,
    passedCount,
    cases,
    testedAt,
  };
}
