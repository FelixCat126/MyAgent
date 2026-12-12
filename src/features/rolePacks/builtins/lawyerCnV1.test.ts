import { describe, expect, it } from 'vitest';
import { LAWYER_CN_ROLE_PACK } from './lawyerCn';
import { LAWYER_CN_V1_MANIFEST } from './lawyerCnV1';
import { LAWYER_CN_V13_MANIFEST } from './lawyerCnV13';
import { LAWYER_CN_V14_MANIFEST } from './lawyerCnV14';
import { LAWYER_CN_V15_MANIFEST } from './lawyerCnV15';
import { LAWYER_CN_V16_MANIFEST } from './lawyerCnV16';
import { LAWYER_CN_V17_MANIFEST } from './lawyerCnV17';

describe('lawyer-cn built-in versions', () => {
  it('keeps independent immutable rollbacks while v1.8 adds hearing preparation', () => {
    expect(LAWYER_CN_ROLE_PACK.version).toBe('1.8.0');
    expect(LAWYER_CN_V1_MANIFEST.version).toBe('1.0.0');
    expect(LAWYER_CN_V13_MANIFEST.version).toBe('1.3.0');
    expect(LAWYER_CN_V14_MANIFEST.version).toBe('1.4.0');
    expect(LAWYER_CN_V15_MANIFEST.version).toBe('1.5.0');
    for (const legacy of [LAWYER_CN_V1_MANIFEST, LAWYER_CN_V13_MANIFEST, LAWYER_CN_V14_MANIFEST, LAWYER_CN_V15_MANIFEST]) {
      expect(legacy).not.toBe(LAWYER_CN_ROLE_PACK);
      expect(legacy.instructions).not.toBe(LAWYER_CN_ROLE_PACK.instructions);
      expect(legacy.tools.some((tool) => tool.id === 'legal-argument-matrix')).toBe(false);
      expect(Object.isFrozen(legacy)).toBe(true);
      expect(Object.isFrozen(legacy.instructions)).toBe(true);
      expect(Object.isFrozen(legacy.workflows)).toBe(true);
      expect(Object.isFrozen(legacy.workflows[0])).toBe(true);
    }
    expect(LAWYER_CN_V1_MANIFEST.tools.some((tool) => tool.id.startsWith('legal-pro-'))).toBe(false);
    expect(LAWYER_CN_V1_MANIFEST.permissions).not.toContain('network.read');
    expect(LAWYER_CN_V13_MANIFEST.tools.some((tool) => tool.id === 'legal-pro-drafting')).toBe(true);
    expect(LAWYER_CN_V14_MANIFEST.tools.some((tool) => tool.id === 'legal-intake') && LAWYER_CN_V14_MANIFEST.tools.some((tool) => tool.id === 'legal-pleading')).toBe(true);
    expect(LAWYER_CN_V15_MANIFEST.tools.some((tool) => tool.id === 'legal-case-law')).toBe(true);
    expect(LAWYER_CN_V16_MANIFEST.version).toBe('1.6.0');
    expect(LAWYER_CN_V16_MANIFEST).not.toBe(LAWYER_CN_ROLE_PACK);
    expect(LAWYER_CN_V16_MANIFEST.tools.some((tool) => tool.id === 'legal-argument-matrix')).toBe(true);
    expect(LAWYER_CN_V16_MANIFEST.tools.some((tool) => tool.id === 'legal-delivery')).toBe(false);
    expect(Object.isFrozen(LAWYER_CN_V16_MANIFEST.workflows)).toBe(true);
    expect(LAWYER_CN_ROLE_PACK.tools.some((tool) => tool.id === 'legal-delivery')).toBe(true);
    expect(LAWYER_CN_V17_MANIFEST.version).toBe('1.7.0');
    expect(LAWYER_CN_V17_MANIFEST).not.toBe(LAWYER_CN_ROLE_PACK);
    expect(LAWYER_CN_V17_MANIFEST.tools.some((tool) => tool.id === 'legal-delivery')).toBe(true);
    expect(LAWYER_CN_V17_MANIFEST.tools.some((tool) => tool.id === 'legal-hearing')).toBe(false);
    expect(Object.isFrozen(LAWYER_CN_V17_MANIFEST.workflows)).toBe(true);
    expect(LAWYER_CN_ROLE_PACK.tools.some((tool) => tool.id === 'legal-hearing')).toBe(true);
  });
});
