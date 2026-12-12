import { describe, expect, it } from 'vitest';
import { redactSensitiveText } from './redactSensitiveText';

describe('local PRC PII & secret redaction utility', () => {
  it('redacts PRC ID cards, mobile phones, bank cards, emails and API keys while preserving normal text', () => {
    const sample = [
      '当事人身份证号 11010119900101123X，手机号 13812345678，',
      '银行卡 6222021234567890123，邮箱 alice.wang@example.com，',
      '以及密钥 sk-proj-1234567890abcdef123456。合同标的额 500000 元。',
    ].join('');
    const res = redactSensitiveText(sample);

    expect(res.totalReplacements).toBe(5);
    expect(res.counts).toEqual({ idCards: 1, phones: 1, bankCards: 1, apiKeys: 1, emails: 1 });
    expect(res.redactedText).toContain('1101**********123X');
    expect(res.redactedText).toContain('138****5678');
    expect(res.redactedText).toContain('6222********0123');
    expect(res.redactedText).toContain('[已脱敏密钥]');
    expect(res.redactedText).toContain('500000 元');
    expect(res.redactedText).not.toContain('11010119900101123X');
    expect(res.redactedText).not.toContain('13812345678');
  });

  it('returns zero replacements on clean text', () => {
    const res = redactSensitiveText('请帮我审查这份设备买卖合同的违约金条款。');
    expect(res.totalReplacements).toBe(0);
    expect(res.redactedText).toBe('请帮我审查这份设备买卖合同的违约金条款。');
  });
});
