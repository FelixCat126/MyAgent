import { checkRunbookPluginCompatibility } from './semver';
import { runbookPluginPermissions } from './permissions';
import { validateRunbookPluginSchema } from './schema';
import {
  RUNBOOK_PLUGIN_API_VERSION,
  RUNBOOK_PLUGIN_CAPABILITIES,
  RUNBOOK_PLUGIN_TEMPLATE_VERSION,
  type RunbookPluginManifest,
  type RunbookPluginPermissions,
  type RunbookPluginTemplate,
  type RunbookPluginTestCase,
} from './types';

const ID = /^[a-z][a-z0-9._-]{1,63}$/;
const KIND = /^[a-z][a-zA-Z0-9_-]{0,40}$/;

function legacyPermissions(manifest: RunbookPluginManifest): RunbookPluginPermissions {
  const permissions = runbookPluginPermissions(manifest);
  return RUNBOOK_PLUGIN_CAPABILITIES.filter((capability) => permissions[capability]);
}

function normalizedManifest(value: RunbookPluginManifest): RunbookPluginManifest {
  const permissions = legacyPermissions(value);
  const sideEffects = runbookPluginPermissions(value).sideEffectNames;
  return {
    id: value.id,
    version: value.version,
    apiVersion: value.apiVersion,
    kind: value.kind,
    inputSchema: value.inputSchema,
    outputSchema: value.outputSchema,
    permissions,
    ...(sideEffects.length ? { sideEffects } : {}),
  };
}

/** Migrates unversioned/v1 packages without silently accepting an incompatible plugin API. */
export function migrateRunbookPluginTemplate(input: unknown): RunbookPluginTemplate {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('插件模板必须是对象');
  const source = input as Record<string, unknown>;
  const templateVersion = source.templateVersion ?? source.templateSchemaVersion ?? 1;
  if (templateVersion !== 1 && templateVersion !== RUNBOOK_PLUGIN_TEMPLATE_VERSION) throw new Error(`不支持的插件模板版本：${String(templateVersion)}`);
  const rawManifest = (source.manifest && typeof source.manifest === 'object' && !Array.isArray(source.manifest) ? source.manifest : source) as Record<string, unknown>;
  const manifest = {
    id: String(rawManifest.id || rawManifest.name || ''),
    version: String(rawManifest.version || '1.0.0'),
    apiVersion: String(rawManifest.apiVersion || RUNBOOK_PLUGIN_API_VERSION),
    kind: String(rawManifest.kind || 'plugin'),
    inputSchema: (rawManifest.inputSchema || { type: 'object', properties: {} }) as RunbookPluginManifest['inputSchema'],
    outputSchema: (rawManifest.outputSchema || { type: 'object' }) as RunbookPluginManifest['outputSchema'],
    permissions: (rawManifest.permissions || []) as RunbookPluginPermissions,
    ...(rawManifest.network !== undefined ? { network: rawManifest.network as boolean } : {}),
    ...(rawManifest.writeFile !== undefined ? { writeFile: rawManifest.writeFile as boolean } : {}),
    ...(rawManifest.paidModel !== undefined ? { paidModel: rawManifest.paidModel as boolean } : {}),
    ...(rawManifest.sideEffects !== undefined ? { sideEffects: rawManifest.sideEffects as RunbookPluginManifest['sideEffects'] } : {}),
  } satisfies RunbookPluginManifest;
  return {
    templateVersion: RUNBOOK_PLUGIN_TEMPLATE_VERSION,
    manifest: normalizedManifest(manifest),
    code: String(source.code || ''),
    tests: Array.isArray(source.tests) ? source.tests as RunbookPluginTestCase[] : [],
  };
}

export function validateRunbookPluginManifest(manifest: RunbookPluginManifest, hostApiVersion = RUNBOOK_PLUGIN_API_VERSION): string[] {
  const errors: string[] = [];
  if (!manifest || typeof manifest !== 'object') return ['manifest 必须是对象'];
  if (!ID.test(manifest.id)) errors.push('插件 id 须以字母开头，仅含小写字母数字、点、下划线和连字符（2–64 字）');
  if (!KIND.test(manifest.kind)) errors.push('插件 kind 无效');
  const compatibility = checkRunbookPluginCompatibility(manifest, hostApiVersion);
  if (!compatibility.compatible) errors.push(compatibility.reason!);
  errors.push(...validateRunbookPluginSchema(manifest.inputSchema, true));
  errors.push(...validateRunbookPluginSchema(manifest.outputSchema).map((error) => `outputSchema: ${error}`));
  if (Array.isArray(manifest.permissions)) {
    if (manifest.permissions.some((permission) => !RUNBOOK_PLUGIN_CAPABILITIES.includes(permission))) errors.push('permissions 含未知能力');
    if (new Set(manifest.permissions).size !== manifest.permissions.length) errors.push('permissions 不能重复');
  } else if (!manifest.permissions || typeof manifest.permissions !== 'object') errors.push('permissions 必须是能力数组或对象');
  for (const capability of ['network', 'writeFile', 'paidModel'] as const) {
    if (manifest[capability] !== undefined && typeof manifest[capability] !== 'boolean') errors.push(`${capability} 必须是布尔值`);
  }
  if (manifest.sideEffects !== undefined && typeof manifest.sideEffects !== 'boolean' && !Array.isArray(manifest.sideEffects)) errors.push('sideEffects 必须是布尔值或字符串数组');
  return errors;
}

/** Authoring helper: migration, manifest/schema validation and API compatibility in one SDK entry. */
export function defineRunbookPlugin(template: unknown, hostApiVersion = RUNBOOK_PLUGIN_API_VERSION): RunbookPluginTemplate {
  const migrated = migrateRunbookPluginTemplate(template);
  const errors = validateRunbookPluginManifest(migrated.manifest, hostApiVersion);
  if (!migrated.code.trim()) errors.push('插件同步源码不能为空');
  if (!migrated.tests.length) errors.push('插件至少需要一个真实测试用例');
  if (errors.length) throw new Error(errors.join('；'));
  return migrated;
}
