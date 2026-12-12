import { describe, expect, it } from 'vitest';
import { BUILTIN_ROLE_PACKS } from './builtins';
import { TEST_RESEARCHER_ROLE_PACK as RESEARCHER_ROLE_PACK } from './testFixtures';
import { runRolePackTests } from './evaluator';
import { assertRolePackManifest, validateRolePackManifest } from './manifest';
import { authorizeRolePack } from './permissions';
import type { RolePackManifest } from './types';

function copy(manifest: RolePackManifest): RolePackManifest {
  return JSON.parse(JSON.stringify(manifest)) as RolePackManifest;
}

describe('RolePackManifest', () => {
  it('ships no legacy researcher or code-reviewer built-ins', () => {
    expect(BUILTIN_ROLE_PACKS).toEqual([]);
  });

  it('rejects incompatible APIs, executable additions and dangling references', () => {
    const incompatible = copy(RESEARCHER_ROLE_PACK);
    incompatible.apiVersion = '2.0.0';
    expect(validateRolePackManifest(incompatible).join('；')).toContain('不兼容');

    const executable = { ...copy(RESEARCHER_ROLE_PACK), code: 'process.exit(1)' };
    expect(validateRolePackManifest(executable).join('；')).toContain('不能附带可执行代码');
    expect(validateRolePackManifest({ ...copy(RESEARCHER_ROLE_PACK), instructions: { ...RESEARCHER_ROLE_PACK.instructions, run: 'evil()' } }).join('；')).toContain('不是允许的字段');

    const dangling = copy(RESEARCHER_ROLE_PACK);
    dangling.evalCases[0].checkId = 'not-registered';
    expect(validateRolePackManifest(dangling).join('；')).toContain('不存在的检查');
    expect(() => assertRolePackManifest(dangling)).toThrow();
  });

  it('rejects functions and prototype-pollution keys instead of storing them', () => {
    expect(validateRolePackManifest({ ...copy(RESEARCHER_ROLE_PACK), callback: () => undefined }).join('；')).toContain('声明式 JSON');
    const polluted = JSON.parse(JSON.stringify(RESEARCHER_ROLE_PACK).replace(/^\{/, '{"__proto__":{"polluted":true},')) as unknown;
    expect(validateRolePackManifest(polluted).join('；')).toContain('禁止的对象键');
  });

  it('uses deny-by-default permissions and requires declaration plus explicit grant', () => {
    const manifest = RESEARCHER_ROLE_PACK;
    expect(authorizeRolePack(manifest, { requestedPermissions: ['network.read'] })).toMatchObject({ allowed: false, code: 'ROLE_PACK_PERMISSION_DENIED' });
    expect(authorizeRolePack(manifest, { grantedPermissions: ['network.read'], requestedPermissions: ['network.read'] })).toEqual({ allowed: true, deniedPermissions: [] });
    expect(authorizeRolePack(manifest, { grantedPermissions: ['files.read'], requestedPermissions: ['files.read'] })).toMatchObject({ allowed: false, code: 'ROLE_PACK_PERMISSION_UNDECLARED' });
  });
});

describe('role pack eval runner', () => {
  it('runs real deterministic cases for a valid role pack fixture', () => {
    const result = runRolePackTests(RESEARCHER_ROLE_PACK, 1234);
    expect(result.cases.filter((item) => !item.passed)).toEqual([]);
    expect(result).toMatchObject({ rolePackId: RESEARCHER_ROLE_PACK.id, version: RESEARCHER_ROLE_PACK.version, passed: true, passedCount: result.total, testedAt: 1234 });
  });
});
