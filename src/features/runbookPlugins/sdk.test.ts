import { describe, expect, it } from 'vitest';
import { authorizeRunbookPluginExecution, runbookPluginPermissions } from './permissions';
import { assertRunbookPluginInput, assertRunbookPluginOutput } from './schema';
import { checkRunbookPluginCompatibility, compareSemver, isRunbookPluginApiCompatible, parseSemver } from './semver';
import { defineRunbookPlugin, migrateRunbookPluginTemplate, validateRunbookPluginManifest } from './sdk';
import type { RunbookPluginManifest } from './types';

function manifest(patch: Partial<RunbookPluginManifest> = {}): RunbookPluginManifest {
  return {
    id: 'math-node', version: '1.2.0', apiVersion: '1.0.0', kind: 'plugin',
    inputSchema: { type: 'object', properties: { value: { type: 'number' } }, required: ['value'] },
    outputSchema: { type: 'object', properties: { doubled: { type: 'number' } }, required: ['doubled'] },
    permissions: [], ...patch,
  };
}

describe('versioned Runbook plugin SDK', () => {
  it('implements semver precedence and host API compatibility', () => {
    expect(parseSemver('1.2.3-alpha.1+build.5')).toMatchObject({ major: 1, minor: 2, patch: 3, prerelease: ['alpha', 1] });
    expect(parseSemver('01.2.3')).toBeNull();
    expect(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10')).toBeLessThan(0);
    expect(compareSemver('1.0.0+one', '1.0.0+two')).toBe(0);
    expect(isRunbookPluginApiCompatible('1.0.0', '1.1.0')).toBe(true);
    expect(isRunbookPluginApiCompatible('1.2.0', '1.1.0')).toBe(false);
    expect(isRunbookPluginApiCompatible('2.0.0', '1.9.0')).toBe(false);
    expect(isRunbookPluginApiCompatible('0.2.0', '0.3.0')).toBe(false);
    expect(checkRunbookPluginCompatibility(manifest({ apiVersion: '2.0.0' }))).toMatchObject({ compatible: false });
  });

  it('migrates unversioned templates and legacy permission objects to canonical v2', () => {
    const migrated = migrateRunbookPluginTemplate({
      manifest: { ...manifest(), permissions: { writeFile: true, sideEffects: ['audit-log'] }, network: true },
      code: 'return { doubled: args.value * 2 };',
      tests: [{ name: 'double', args: { value: 2 }, expect: { equals: { doubled: 4 } } }],
    });
    expect(migrated.templateVersion).toBe(2);
    expect(migrated.manifest.permissions).toEqual(['network', 'writeFile', 'sideEffects']);
    expect(migrated.manifest.sideEffects).toEqual(['audit-log']);
    expect(migrated.manifest.apiVersion).toBe('1.0.0');
    expect(runbookPluginPermissions(migrated.manifest)).toMatchObject({ network: true, writeFile: true, sideEffects: true, sideEffectNames: ['audit-log'] });
    expect(() => defineRunbookPlugin(migrated)).not.toThrow();
    expect(() => migrateRunbookPluginTemplate({ templateVersion: 99 })).toThrow('模板版本');
  });

  it('validates both input and output schemas and denies undeclared capabilities', () => {
    const value = manifest();
    expect(validateRunbookPluginManifest(value)).toEqual([]);
    expect(() => assertRunbookPluginInput(value.inputSchema, { value: 2 })).not.toThrow();
    expect(() => assertRunbookPluginInput(value.inputSchema, { value: '2' })).toThrow('input.value');
    expect(() => assertRunbookPluginOutput(value.outputSchema, { doubled: 4 })).not.toThrow();
    expect(() => assertRunbookPluginOutput(value.outputSchema, {})).toThrow('必填');
    expect(authorizeRunbookPluginExecution(value, { capabilities: { network: true } })).toMatchObject({ allowed: false, code: 'PLUGIN_PERMISSION_DENIED' });
    expect(authorizeRunbookPluginExecution(manifest({ permissions: ['network'] }), { capabilities: { network: true } })).toEqual({ allowed: true, approvalRequired: false });
  });

  it('requires explicit approval for write/side-effect plugins by default', () => {
    const writer = manifest({ permissions: ['writeFile'] });
    expect(authorizeRunbookPluginExecution(writer)).toMatchObject({ allowed: false, code: 'APPROVAL_REQUIRED', approvalRequired: true });
    expect(authorizeRunbookPluginExecution(writer, { approved: true, capabilities: { writeFile: true } })).toEqual({ allowed: true, approvalRequired: false });
  });
});
