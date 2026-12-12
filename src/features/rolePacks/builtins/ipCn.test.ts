import { describe, expect, it } from 'vitest';
import { runRolePackTests } from '../evaluator';
import { validateRolePackManifest } from '../manifest';
import { IP_CN_MANIFEST, IP_CN_ROLE_PACK } from './ipCn';

describe('ip-cn built-in RolePackManifest', () => {
  it('is a valid source-first pack with only scoped host references and permissions', () => {
    expect(validateRolePackManifest(IP_CN_ROLE_PACK)).toEqual([]);
    expect(IP_CN_MANIFEST).toBe(IP_CN_ROLE_PACK);
    expect(IP_CN_ROLE_PACK.id).toBe('ip-cn');
    expect(IP_CN_ROLE_PACK.permissions).toEqual(['files.read', 'documents.write', 'tools.invoke']);
    expect(IP_CN_ROLE_PACK.tools.map((tool) => tool.target)).toEqual(['ip.review.run', 'ip.delivery.run']);
    expect(IP_CN_ROLE_PACK.workflows.map((workflow) => workflow.ref)).toEqual(['ip.review', 'ip.delivery']);
    for (const tool of IP_CN_ROLE_PACK.tools) {
      expect(tool.permissions).not.toContain('network.read');
      expect(tool.target.startsWith('legal.')).toBe(false);
      expect(tool.target).not.toContain('lawyer');
    }
    expect(IP_CN_ROLE_PACK.checks.some((check) => check.kind === 'loss-calculation' || check.kind === 'legal-citation')).toBe(false);
  });

  it('covers patent, trademark and work review with closed schemas and explicit no-conclusion rules', () => {
    expect(IP_CN_ROLE_PACK.intents.map((intent) => intent.inputSchemaRef)).toEqual(expect.arrayContaining([
      'patent-claim-comparison', 'trademark-comparison', 'work-evidence-timeline',
    ]));
    for (const schemaId of ['patent-claim-comparison', 'trademark-comparison', 'work-evidence-timeline']) {
      expect(IP_CN_ROLE_PACK.schemas[schemaId].additionalProperties).toBe(false);
    }
    expect(IP_CN_ROLE_PACK.schemas['trademark-comparison'].properties).toMatchObject({
      left: { properties: { image: { required: ['uri', 'mimeType', 'width', 'height', 'byteLength', 'sha256', 'source'] } } },
      right: { properties: { goods: { items: { required: ['id', 'description', 'classNumber', 'classificationVersion', 'sources'] } } } },
    });
    const rules = [IP_CN_ROLE_PACK.instructions.system, ...IP_CN_ROLE_PACK.instructions.guidelines].join('\n');
    for (const phrase of ['侵权', '无效', '近似', '混淆', '权属', '未定位不等于未具备', '分类版本', '原始精度']) {
      expect(rules).toContain(phrase);
    }
  });

  it('runs six deterministic cases and rejects infringement, confusion and ownership conclusion fields', () => {
    const result = runRolePackTests(IP_CN_ROLE_PACK, 1234);
    expect(result.cases.filter((item) => !item.passed)).toEqual([]);
    expect(result).toMatchObject({
      rolePackId: 'ip-cn', version: '1.0.0', passed: true, total: 6, passedCount: 6, testedAt: 1234,
    });
    expect(result.cases.map((item) => item.checkId)).toEqual(expect.arrayContaining([
      'patent-claim-schema-check', 'trademark-comparison-schema-check', 'work-timeline-schema-check',
    ]));
    for (const caseId of ['patent-auto-infringement-rejected', 'trademark-auto-confusion-rejected', 'work-auto-ownership-rejected']) {
      expect(result.cases.find((item) => item.caseId === caseId)?.actual.issues.map((issue) => issue.code)).toEqual(['additional-property']);
    }
    const workCase = IP_CN_ROLE_PACK.evalCases.find((item) => item.id === 'work-earliest-assertion-ambiguous');
    expect(workCase?.input).toMatchObject({ earliestStatus: 'ambiguous' });
  });
});
