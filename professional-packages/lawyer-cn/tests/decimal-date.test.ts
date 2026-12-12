import { describe, expect, it } from 'vitest';
import { calculateLoss } from '../src/legalPro/calculation';
import { addDaysToIsoDate, daysFromIsoDate, isoDateFromDays, isoWeekday } from '../src/shared/date';
import { sha256Hex } from '../src/shared/sha256';
import { parseAbsoluteUrl } from '../src/shared/url';

describe('deterministic shared primitives', () => {
  it('keeps decimal strings exact beyond Number.MAX_SAFE_INTEGER', () => {
    const result = calculateLoss({ currency: 'CNY', items: [
      { id: 'large', label: '大额本金', kind: 'principal', amount: '9007199254740993.01', evidenceIds: ['e1'], explanation: '精确字符串金额' },
      { id: 'small', label: '追加损失', kind: 'repair', amount: '0.09', evidenceIds: ['e2'], explanation: '精确小数' },
      { id: 'recovery', label: '回收', kind: 'recovery', amount: '0.10', evidenceIds: ['e3'], explanation: '扣减' },
    ] });
    expect(result.total).toBe('9007199254740993.00');
    expect(result.scenarios[0].lines[0].amount).toBe('9007199254740993.01');
  });

  it('uses civil calendar arithmetic without a host timezone', () => {
    expect(addDaysToIsoDate('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysToIsoDate('2024-02-29', 1)).toBe('2024-03-01');
    expect(addDaysToIsoDate('2023-02-28', 1)).toBe('2023-03-01');
    expect(isoWeekday('1970-01-01')).toBe(4);
    expect(isoDateFromDays(daysFromIsoDate('2026-04-21'))).toBe('2026-04-21');
    expect(() => addDaysToIsoDate('2023-02-29', 1)).toThrow('无效日期');
  });

  it('matches SHA-256 and constrains source URL authorities without a URL global', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(parseAbsoluteUrl('https://flk.npc.gov.cn/detail?id=abc')).toEqual({ protocol: 'https:', hostname: 'flk.npc.gov.cn' });
    expect(parseAbsoluteUrl('https://flk.npc.gov.cn.evil.example/case')).toMatchObject({ hostname: 'flk.npc.gov.cn.evil.example' });
    expect(parseAbsoluteUrl('https://user@flk.npc.gov.cn/case')).toBeUndefined();
    expect(parseAbsoluteUrl('https://flk.npc.gov.cn./case')).toBeUndefined();
  });
});
